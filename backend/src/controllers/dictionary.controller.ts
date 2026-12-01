import { Response } from 'express';
import { dbAsync } from '../database/db.js';
import { AuthRequest } from '../middleware/auth.js';

interface DictionaryApiMeaning {
  partOfSpeech: string;
  definitions: Array<{
    definition: string;
    example?: string;
    synonyms?: string[];
  }>;
  synonyms?: string[];
}

interface DictionaryApiEntry {
  word: string;
  phonetic?: string;
  meanings: DictionaryApiMeaning[];
}

async function fetchFromDatamuseApi(word: string): Promise<DictionaryApiEntry | null> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 5000);

    const response = await fetch(
      `https://api.datamuse.com/words?sp=${encodeURIComponent(word)}&md=dr&ipa=1&max=1`,
      { signal: controller.signal }
    );
    clearTimeout(timeoutId);

    if (!response.ok) return null;

    const rawData: any = await response.json();
    if (!Array.isArray(rawData) || rawData.length === 0) return null;

    const entry = rawData[0];
    if (!entry.defs || !Array.isArray(entry.defs) || entry.defs.length === 0) return null;
    if (entry.word?.toLowerCase() !== word.toLowerCase()) return null;

    const ipaTag = (entry.tags || []).find((t: string) => t.startsWith('ipa_pron:'));
    const phonetic = ipaTag ? `/${ipaTag.replace('ipa_pron:', '').trim()}/` : '';

    const posMap: Record<string, string> = {
      n: 'noun',
      v: 'verb',
      adj: 'adjective',
      adv: 'adverb',
      u: 'other'
    };

    const grouped: Record<string, Array<{ definition: string }>> = {};
    for (const rawDef of entry.defs) {
      const [posCode, ...rest] = String(rawDef).split('\t');
      const defText = rest.join('\t').trim();
      if (!defText) continue;
      const pos = posMap[posCode] || posCode || 'noun';
      if (!grouped[pos]) grouped[pos] = [];
      if (grouped[pos].length < 3) {
        grouped[pos].push({ definition: defText });
      }
    }

    const meanings: DictionaryApiMeaning[] = Object.entries(grouped).map(
      ([partOfSpeech, definitions]) => ({
        partOfSpeech,
        definitions
      })
    );

    if (meanings.length === 0) return null;

    return {
      word: entry.word,
      phonetic,
      meanings
    };
  } catch (err) {
    console.warn('Datamuse API fallback failed:', err);
    return null;
  }
}

async function fetchFromDictionaryApiOnly(word: string): Promise<DictionaryApiEntry | null> {
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 3500);

    const response = await fetch(
      `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(word)}`,
      {
        signal: controller.signal,
        headers: {
          'User-Agent': 'EnglishGoApp/1.0',
          Accept: 'application/json'
        }
      }
    );
    clearTimeout(timeoutId);

    if (!response.ok) return null;

    const rawData: any = await response.json();
    if (!Array.isArray(rawData) || rawData.length === 0) return null;

    const first = rawData[0];
    const phoneticText =
      first.phonetic ||
      first.phonetics?.find((p: any) => p.text)?.text ||
      '';

    const meanings: DictionaryApiMeaning[] = (first.meanings || []).map((m: any) => ({
      partOfSpeech: m.partOfSpeech || '',
      synonyms: (m.synonyms || []).slice(0, 5),
      definitions: (m.definitions || []).slice(0, 3).map((d: any) => ({
        definition: d.definition,
        example: d.example,
        synonyms: (d.synonyms || []).slice(0, 4)
      }))
    }));

    return {
      word: first.word || word,
      phonetic: phoneticText,
      meanings
    };
  } catch {
    return null;
  }
}

export async function fetchFromDictionaryApi(word: string): Promise<DictionaryApiEntry | null> {
  // Run both dictionary APIs in parallel with tight timeouts so total latency stays under 3.5s
  const [dictResult, datamuseResult] = await Promise.all([
    fetchFromDictionaryApiOnly(word),
    fetchFromDatamuseApi(word)
  ]);

  return dictResult || datamuseResult;
}

export const dictionaryController = {
  async search(req: AuthRequest, res: Response): Promise<void> {
    try {
      const userId = req.user?.id;
      const rawQuery = String(req.query.q || '').trim();

      if (!rawQuery) {
        res.status(400).json({ success: false, message: 'Search query "q" is required' });
        return;
      }

      const normalized = rawQuery.toLowerCase();

      // 1. Search in local SQLite vocabularies (both English word and Vietnamese meaning)
      const localMatches = await dbAsync.all<any>(
        `SELECT v.*, t.title as topic_title,
          COALESCE(uvp.is_learned, 0) as is_learned,
          COALESCE(uvp.is_favorite, 0) as is_favorite
         FROM vocabularies v
         LEFT JOIN topics t ON t.id = v.topic_id
         LEFT JOIN user_vocabulary_progress uvp ON uvp.vocabulary_id = v.id AND uvp.user_id = ?
         WHERE LOWER(v.word) LIKE ? OR LOWER(v.meaning_vi) LIKE ?
         ORDER BY CASE WHEN LOWER(v.word) = ? THEN 0 ELSE 1 END, v.id ASC
         LIMIT 10`,
        [userId || 0, `%${normalized}%`, `%${normalized}%`, normalized]
      );

      // 2. Query external Free Dictionary API for single-word or English phrase
      let apiEntry: DictionaryApiEntry | null = null;
      if (/^[a-zA-Z\s-]+$/.test(rawQuery)) {
        apiEntry = await fetchFromDictionaryApi(normalized);
      }

      // 3. Save to dictionary_history if found in either local DB or Dictionary API
      if (userId && (localMatches.length > 0 || apiEntry)) {
        try {
          const exactLocal = localMatches.find((m) => m.word.toLowerCase() === normalized);
          const historyWord = apiEntry?.word || exactLocal?.word || rawQuery;
          const historyPhonetic = apiEntry?.phonetic || exactLocal?.phonetic || '';
          const historyPos =
            apiEntry?.meanings?.[0]?.partOfSpeech || exactLocal?.part_of_speech || '';
          const historyMeaning =
            exactLocal?.meaning_vi ||
            apiEntry?.meanings?.[0]?.definitions?.[0]?.definition ||
            '';
          const historyExample =
            exactLocal?.example_en ||
            apiEntry?.meanings?.[0]?.definitions?.[0]?.example ||
            '';
          const source = apiEntry ? 'dictionary_api' : 'sqlite';

          await dbAsync.run(
            `INSERT INTO dictionary_history (user_id, word, phonetic, part_of_speech, meaning, example, source, searched_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
             ON CONFLICT(user_id, word) DO UPDATE SET
               phonetic = COALESCE(NULLIF(excluded.phonetic, ''), dictionary_history.phonetic),
               part_of_speech = COALESCE(NULLIF(excluded.part_of_speech, ''), dictionary_history.part_of_speech),
               meaning = COALESCE(NULLIF(excluded.meaning, ''), dictionary_history.meaning),
               example = COALESCE(NULLIF(excluded.example, ''), dictionary_history.example),
               source = excluded.source,
               searched_at = CURRENT_TIMESTAMP`,
            [
              userId,
              historyWord,
              historyPhonetic,
              historyPos,
              historyMeaning,
              historyExample,
              source
            ]
          );
        } catch (histErr: any) {
          console.warn('Could not save dictionary history (e.g. stale user after redeploy):', histErr?.message);
        }
      }

      res.json({
        success: true,
        data: {
          query: rawQuery,
          localMatches,
          apiEntry
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  },

  async getHistory(req: AuthRequest, res: Response): Promise<void> {
    try {
      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
      }

      const history = await dbAsync.all<any>(
        `SELECT dh.*,
          v.id as vocabulary_id,
          v.topic_id as topic_id,
          COALESCE(uvp.is_favorite, 0) as is_favorite,
          COALESCE(uvp.is_learned, 0) as is_learned
         FROM dictionary_history dh
         LEFT JOIN vocabularies v ON LOWER(v.word) = LOWER(dh.word)
         LEFT JOIN user_vocabulary_progress uvp ON uvp.vocabulary_id = v.id AND uvp.user_id = dh.user_id
         WHERE dh.user_id = ?
         ORDER BY dh.searched_at DESC
         LIMIT 25`,
        [userId]
      );

      res.json({ success: true, data: history });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  },

  async clearHistory(req: AuthRequest, res: Response): Promise<void> {
    try {
      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
      }

      await dbAsync.run('DELETE FROM dictionary_history WHERE user_id = ?', [userId]);
      res.json({ success: true, message: 'Search history cleared' });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  },

  async saveWord(req: AuthRequest, res: Response): Promise<void> {
    try {
      const userId = req.user?.id;
      if (!userId) {
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
      }

      const {
        word,
        phonetic = '',
        part_of_speech = 'noun',
        meaning_vi,
        example_en = '',
        example_vi = '',
        mark_favorite = true
      } = req.body;

      if (!word || !meaning_vi) {
        res.status(400).json({ success: false, message: 'Word and meaning are required' });
        return;
      }

      // Check if word already exists in vocabularies
      let vocab = await dbAsync.get<any>(
        'SELECT * FROM vocabularies WHERE LOWER(word) = LOWER(?)',
        [word.trim()]
      );

      if (!vocab) {
        // Ensure a "Personal Dictionary" topic exists
        let personalTopic = await dbAsync.get<any>(
          "SELECT * FROM topics WHERE title = 'Saved Dictionary' AND category = 'vocabulary'"
        );

        if (!personalTopic) {
          const topicResult = await dbAsync.run(
            `INSERT INTO topics (title, description, icon, category, level, order_index)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              'Saved Dictionary',
              'Words saved from your Dictionary searches',
              'bookmark',
              'vocabulary',
              'All Levels',
              99
            ]
          );
          personalTopic = { id: topicResult.lastID };
        }

        const insertVocab = await dbAsync.run(
          `INSERT INTO vocabularies (topic_id, word, phonetic, part_of_speech, meaning_vi, example_en, example_vi, audio_url)
           VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`,
          [
            personalTopic.id,
            word.trim(),
            phonetic,
            part_of_speech,
            meaning_vi,
            example_en || `Example sentence using "${word.trim()}".`,
            example_vi || meaning_vi
          ]
        );
        vocab = { id: insertVocab.lastID, topic_id: personalTopic.id };
      }

      if (mark_favorite) {
        const existingProgress = await dbAsync.get<any>(
          'SELECT * FROM user_vocabulary_progress WHERE user_id = ? AND vocabulary_id = ?',
          [userId, vocab.id]
        );

        if (existingProgress) {
          await dbAsync.run(
            'UPDATE user_vocabulary_progress SET is_favorite = 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
            [existingProgress.id]
          );
        } else {
          await dbAsync.run(
            `INSERT INTO user_vocabulary_progress (user_id, vocabulary_id, is_learned, is_favorite, review_count)
             VALUES (?, ?, 0, 1, 0)`,
            [userId, vocab.id]
          );
        }
      }

      res.json({
        success: true,
        message: 'Saved to your vocabulary & favorites',
        data: { vocabularyId: vocab.id, topicId: vocab.topic_id }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  }
};
