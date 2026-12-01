import { Response } from 'express';
import { dbAsync } from '../database/db.js';
import { AuthRequest } from '../middleware/auth.js';
import { fetchFromDictionaryApi } from './dictionary.controller.js';

const DYNAMIC_WORD_POOL: Array<{ word: string; fallbackDef: string; fallbackPos: string }> = [
  { word: 'ubiquitous', fallbackDef: 'Present, appearing, or found everywhere.', fallbackPos: 'adjective' },
  { word: 'pragmatic', fallbackDef: 'Dealing with things sensibly and realistically in a practical way.', fallbackPos: 'adjective' },
  { word: 'resilient', fallbackDef: 'Able to withstand or recover quickly from difficult conditions.', fallbackPos: 'adjective' },
  { word: 'coherent', fallbackDef: 'Logical and consistent; easy to understand.', fallbackPos: 'adjective' },
  { word: 'mitigate', fallbackDef: 'Make less severe, serious, or painful.', fallbackPos: 'verb' },
  { word: 'alleviate', fallbackDef: 'Make suffering, deficiency, or a problem less severe.', fallbackPos: 'verb' },
  { word: 'ambiguous', fallbackDef: 'Open to more than one interpretation; not having one obvious meaning.', fallbackPos: 'adjective' },
  { word: 'proficient', fallbackDef: 'Competent or skilled in doing or using something.', fallbackPos: 'adjective' },
  { word: 'versatile', fallbackDef: 'Able to adapt or be adapted to many different functions or activities.', fallbackPos: 'adjective' },
  { word: 'meticulous', fallbackDef: 'Showing great attention to detail; very careful and precise.', fallbackPos: 'adjective' },
  { word: 'eloquent', fallbackDef: 'Fluent or persuasive in speaking or writing.', fallbackPos: 'adjective' },
  { word: 'tenacious', fallbackDef: 'Tending to keep a firm hold of something; persistent and determined.', fallbackPos: 'adjective' },
  { word: 'feasible', fallbackDef: 'Possible to do easily or conveniently.', fallbackPos: 'adjective' },
  { word: 'diligent', fallbackDef: 'Having or showing care and conscientiousness in work or duties.', fallbackPos: 'adjective' },
  { word: 'candid', fallbackDef: 'Truthful and straightforward; frank.', fallbackPos: 'adjective' },
  { word: 'catalyst', fallbackDef: 'A person or thing that precipitates an event or change.', fallbackPos: 'noun' },
  { word: 'incentive', fallbackDef: 'A thing that motivates or encourages someone to do something.', fallbackPos: 'noun' },
  { word: 'momentum', fallbackDef: 'The impetus gained by a moving object or developing course of events.', fallbackPos: 'noun' },
  { word: 'paradigm', fallbackDef: 'A typical example, pattern, or model of something.', fallbackPos: 'noun' },
  { word: 'synthesize', fallbackDef: 'Combine a number of things into a coherent whole.', fallbackPos: 'verb' }
];

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const quizController = {
  async getQuizzes(req: AuthRequest, res: Response): Promise<void> {
    try {
      const userId = req.user?.id;
      const quizzes = await dbAsync.all<any>(
        `SELECT q.id, q.title, q.type, q.time_limit_seconds,
          (SELECT COUNT(*) FROM json_each(q.questions_json)) as total_questions,
          (SELECT MAX(qr.score) FROM quiz_results qr WHERE qr.quiz_id = q.id AND qr.user_id = ?) as highest_score
         FROM quizzes q
         WHERE q.type != 'daily_dynamic'
         ORDER BY q.id ASC`,
        [userId || 0]
      );

      res.json({ success: true, data: quizzes });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  },

  async getDailyDynamicQuiz(req: AuthRequest, res: Response): Promise<void> {
    try {
      const today = new Date().toISOString().split('T')[0];
      const dynamicTitle = `Daily Dictionary Challenge (${today})`;
      const forceRefresh = req.query.refresh === '1';

      if (!forceRefresh) {
        const existingQuiz = await dbAsync.get<any>(
          `SELECT * FROM quizzes WHERE type = 'daily_dynamic' AND title = ?`,
          [dynamicTitle]
        );
        if (existingQuiz) {
          res.json({
            success: true,
            data: {
              ...existingQuiz,
              questions: JSON.parse(existingQuiz.questions_json)
            }
          });
          return;
        }
      }

      // Pick 5 random target words from pool
      const selectedItems = shuffleArray(DYNAMIC_WORD_POOL).slice(0, 5);

      // Fetch live definitions & phonetics from Dictionary API in parallel
      const dictEntries = await Promise.all(
        selectedItems.map((item) => fetchFromDictionaryApi(item.word))
      );

      const questions = selectedItems.map((item, idx) => {
        const apiData = dictEntries[idx];
        const firstMeaning = apiData?.meanings?.[0];
        const firstDef = firstMeaning?.definitions?.[0];

        const definition = firstDef?.definition || item.fallbackDef;
        const partOfSpeech = firstMeaning?.partOfSpeech || item.fallbackPos;
        const phonetic = apiData?.phonetic || '';
        const example = firstDef?.example || '';

        const distractors = shuffleArray(
          DYNAMIC_WORD_POOL.filter((w) => w.word !== item.word).map((w) => w.word)
        ).slice(0, 3);

        const options = shuffleArray([item.word, ...distractors]);

        return {
          id: idx + 1,
          question: `Which word matches this definition (${partOfSpeech}):\n"${definition}"`,
          options,
          correct_answer: item.word,
          explanation: `"${item.word}" ${phonetic ? `(${phonetic}) ` : ''}means: ${definition}`,
          wordData: {
            word: item.word,
            phonetic,
            part_of_speech: partOfSpeech,
            meaning: definition,
            example
          }
        };
      });

      const existingRow = await dbAsync.get<any>(
        `SELECT id FROM quizzes WHERE type = 'daily_dynamic'`
      );

      let quizId: number;
      if (existingRow) {
        await dbAsync.run(
          `UPDATE quizzes SET title = ?, time_limit_seconds = ?, questions_json = ? WHERE id = ?`,
          [dynamicTitle, 180, JSON.stringify(questions), existingRow.id]
        );
        quizId = existingRow.id;
      } else {
        const inserted = await dbAsync.run(
          `INSERT INTO quizzes (title, type, time_limit_seconds, questions_json)
           VALUES (?, 'daily_dynamic', 180, ?)`,
          [dynamicTitle, JSON.stringify(questions)]
        );
        quizId = inserted.lastID;
      }

      res.json({
        success: true,
        data: {
          id: quizId,
          title: dynamicTitle,
          type: 'daily_dynamic',
          time_limit_seconds: 180,
          questions
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  },

  async getQuizDetail(req: AuthRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const quiz = await dbAsync.get<any>('SELECT * FROM quizzes WHERE id = ?', [id]);

      if (!quiz) {
        res.status(404).json({ success: false, message: 'Quiz not found' });
        return;
      }

      res.json({
        success: true,
        data: {
          ...quiz,
          questions: JSON.parse(quiz.questions_json)
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  },

  async submitQuiz(req: AuthRequest, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const userId = req.user?.id;
      const { userAnswers, timeSpentSeconds } = req.body;

      if (!userId) {
        res.status(401).json({ success: false, message: 'Unauthorized' });
        return;
      }

      const quiz = await dbAsync.get<any>('SELECT * FROM quizzes WHERE id = ?', [id]);
      if (!quiz) {
        res.status(404).json({ success: false, message: 'Quiz not found' });
        return;
      }

      const questions = JSON.parse(quiz.questions_json);
      let correctCount = 0;
      const reviewDetails: any[] = [];

      for (const q of questions) {
        const selected = userAnswers?.[q.id];
        const isCorrect = selected === q.correct_answer;
        if (isCorrect) correctCount++;

        reviewDetails.push({
          id: q.id,
          question: q.question,
          selected,
          correct_answer: q.correct_answer,
          isCorrect,
          explanation: q.explanation,
          ...(q.wordData ? { wordData: q.wordData } : {})
        });
      }

      const totalQuestions = questions.length;
      const score = Math.round((correctCount / totalQuestions) * 100);

      // Save result
      const insertResult = await dbAsync.run(
        `INSERT INTO quiz_results (user_id, quiz_id, score, total_questions, time_spent_seconds)
         VALUES (?, ?, ?, ?, ?)`,
        [userId, id, score, totalQuestions, timeSpentSeconds || 0]
      );

      // Update daily stats
      const today = new Date().toISOString().split('T')[0];
      const existingStat = await dbAsync.get<any>(
        'SELECT * FROM user_daily_stats WHERE user_id = ? AND date = ?',
        [userId, today]
      );

      if (existingStat) {
        const newAvg = Math.round((existingStat.quiz_score_avg + score) / 2);
        await dbAsync.run(
          `UPDATE user_daily_stats 
           SET lessons_completed = lessons_completed + 1, quiz_score_avg = ?, study_time_minutes = study_time_minutes + ? 
           WHERE id = ?`,
          [newAvg, Math.max(1, Math.round((timeSpentSeconds || 60) / 60)), existingStat.id]
        );
      } else {
        await dbAsync.run(
          `INSERT INTO user_daily_stats (user_id, date, words_learned, lessons_completed, quiz_score_avg, study_time_minutes)
           VALUES (?, ?, 0, 1, ?, ?)`,
          [userId, today, score, Math.max(1, Math.round((timeSpentSeconds || 60) / 60))]
        );
      }

      res.json({
        success: true,
        message: 'Quiz submitted successfully',
        data: {
          resultId: insertResult.lastID,
          score,
          correctCount,
          totalQuestions,
          timeSpentSeconds,
          reviewDetails
        }
      });
    } catch (err: any) {
      res.status(500).json({ success: false, message: err.message });
    }
  }
};
