import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { dictionaryService } from '../../services/dictionary.service';
import { vocabularyService } from '../../services/vocabulary.service';
import { speakEnglish } from '../../utils/speech';
import { Colors } from '../../constants/colors';

type SubTab = 'search' | 'favorites' | 'history';

export default function DictionaryScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ q?: string; tab?: SubTab }>();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<SubTab>(params.tab || 'search');
  const [searchInput, setSearchInput] = useState(params.q || '');
  const [submittedQuery, setSubmittedQuery] = useState(params.q || '');

  useEffect(() => {
    if (params.q) {
      setSearchInput(params.q);
      setSubmittedQuery(params.q);
      setActiveTab('search');
    } else if (params.tab) {
      setActiveTab(params.tab);
    }
  }, [params.q, params.tab]);

  // Dictionary search query (SQLite + Dictionary API)
  const {
    data: searchData,
    isLoading: isSearching,
    isError: isSearchError,
    error: searchError
  } = useQuery({
    queryKey: ['dictionarySearch', submittedQuery],
    queryFn: async () => {
      const res = await dictionaryService.search(submittedQuery);
      queryClient.invalidateQueries({ queryKey: ['dictionaryHistory'] });
      return res;
    },
    enabled: submittedQuery.trim().length > 0
  });

  // Favorites query
  const { data: favorites, isLoading: isFavLoading } = useQuery({
    queryKey: ['favoriteWords'],
    queryFn: vocabularyService.getFavorites
  });

  // History query
  const { data: history, isLoading: isHistoryLoading } = useQuery({
    queryKey: ['dictionaryHistory'],
    queryFn: dictionaryService.getHistory
  });

  // Toggle favorite on existing SQLite word
  const toggleFavMutation = useMutation({
    mutationFn: (wordId: number) => vocabularyService.toggleFavorite(wordId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['favoriteWords'] });
      queryClient.invalidateQueries({ queryKey: ['dictionarySearch', submittedQuery] });
      queryClient.invalidateQueries({ queryKey: ['dictionaryHistory'] });
    }
  });

  // Save API word into SQLite + Favorites
  const saveWordMutation = useMutation({
    mutationFn: dictionaryService.saveWord,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['favoriteWords'] });
      queryClient.invalidateQueries({ queryKey: ['topics'] });
      queryClient.invalidateQueries({ queryKey: ['dictionarySearch', submittedQuery] });
      queryClient.invalidateQueries({ queryKey: ['dictionaryHistory'] });
      Alert.alert('Saved!', 'Word added to your Saved Dictionary & Favorites.');
    },
    onError: (err: any) => {
      Alert.alert('Error', err.message || 'Could not save word.');
    }
  });

  const clearHistoryMutation = useMutation({
    mutationFn: dictionaryService.clearHistory,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['dictionaryHistory'] });
    }
  });

  const handleSearch = (keyword?: string) => {
    const q = (keyword ?? searchInput).trim();
    if (!q) return;
    setSearchInput(q);
    setSubmittedQuery(q);
    setActiveTab('search');
  };

  const handleSaveApiEntry = () => {
    const entry = searchData?.apiEntry;
    if (!entry) return;
    const firstMeaning = entry.meanings?.[0];
    const firstDef = firstMeaning?.definitions?.[0];

    saveWordMutation.mutate({
      word: entry.word,
      phonetic: entry.phonetic || '',
      part_of_speech: firstMeaning?.partOfSpeech || 'noun',
      meaning_vi: firstDef?.definition || entry.word,
      example_en: firstDef?.example || '',
      mark_favorite: true
    });
  };

  return (
    <View style={styles.container}>
      {/* Search Bar */}
      <View style={styles.searchHeader}>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={20} color={Colors.textMuted} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search English or Vietnamese word..."
            placeholderTextColor={Colors.textMuted}
            value={searchInput}
            onChangeText={setSearchInput}
            onSubmitEditing={() => handleSearch()}
            returnKeyType="search"
            autoCapitalize="none"
          />
          {searchInput.length > 0 && (
            <TouchableOpacity
              onPress={() => {
                setSearchInput('');
                setSubmittedQuery('');
              }}
            >
              <Ionicons name="close-circle" size={18} color={Colors.textMuted} />
            </TouchableOpacity>
          )}
        </View>
        <TouchableOpacity style={styles.searchBtn} onPress={() => handleSearch()}>
          <Text style={styles.searchBtnText}>Go</Text>
        </TouchableOpacity>
      </View>

      {/* Sub-navigation Tabs: Search / Favorites / History */}
      <View style={styles.tabRow}>
        <TouchableOpacity
          style={[styles.tabPill, activeTab === 'search' && styles.tabPillActive]}
          onPress={() => setActiveTab('search')}
        >
          <Ionicons
            name="book-outline"
            size={15}
            color={activeTab === 'search' ? Colors.white : Colors.textSecondary}
          />
          <Text style={[styles.tabText, activeTab === 'search' && styles.tabTextActive]}>
            Dictionary
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabPill, activeTab === 'favorites' && styles.tabPillActive]}
          onPress={() => setActiveTab('favorites')}
        >
          <Ionicons
            name="heart"
            size={15}
            color={activeTab === 'favorites' ? Colors.white : Colors.error}
          />
          <Text style={[styles.tabText, activeTab === 'favorites' && styles.tabTextActive]}>
            Favorites ({favorites?.length || 0})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.tabPill, activeTab === 'history' && styles.tabPillActive]}
          onPress={() => setActiveTab('history')}
        >
          <Ionicons
            name="time-outline"
            size={15}
            color={activeTab === 'history' ? Colors.white : Colors.textSecondary}
          />
          <Text style={[styles.tabText, activeTab === 'history' && styles.tabTextActive]}>
            History ({history?.length || 0})
          </Text>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        {/* TAB 1: SEARCH RESULT */}
        {activeTab === 'search' && (
          <View>
            {!submittedQuery ? (
              <View style={styles.emptyCard}>
                <Ionicons name="search-circle-outline" size={48} color={Colors.primary} />
                <Text style={styles.emptyTitle}>Smart Dictionary</Text>
                <Text style={styles.emptyDesc}>
                  Search across your local SQLite lessons and the online English Dictionary API.
                </Text>
                <View style={styles.chipRow}>
                  {['Curriculum', 'Resilience', 'Algorithm', 'Serendipity'].map((w) => (
                    <TouchableOpacity key={w} style={styles.sampleChip} onPress={() => handleSearch(w)}>
                      <Text style={styles.sampleChipText}>{w}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            ) : isSearching ? (
              <View style={styles.centerBox}>
                <ActivityIndicator size="large" color={Colors.primary} />
                <Text style={styles.loadingText}>Searching SQLite & Dictionary API...</Text>
              </View>
            ) : isSearchError ? (
              <View style={styles.emptyCard}>
                <Ionicons name="alert-circle-outline" size={40} color={Colors.error} />
                <Text style={styles.emptyTitle}>Search failed</Text>
                <Text style={styles.emptyDesc}>
                  {(searchError as any)?.message || 'Check your backend connection and try again.'}
                </Text>
              </View>
            ) : (
              <View>
                {/* Local SQLite Matches */}
                {searchData?.localMatches && searchData.localMatches.length > 0 && (
                  <View style={styles.section}>
                    <Text style={styles.sectionLabel}>FROM YOUR LESSONS (SQLITE)</Text>
                    {searchData.localMatches.map((item) => (
                      <View key={item.id} style={styles.wordCard}>
                        <View style={styles.wordCardTop}>
                          <View style={{ flex: 1 }}>
                            <View style={styles.wordHeaderRow}>
                              <Text style={styles.wordTitle}>{item.word}</Text>
                              <Text style={styles.posTag}>{item.part_of_speech}</Text>
                            </View>
                            <Text style={styles.phonetic}>{item.phonetic}</Text>
                          </View>

                          <TouchableOpacity
                            style={styles.iconCircle}
                            onPress={() => speakEnglish(item.word, 0.85)}
                          >
                            <Ionicons name="volume-high" size={20} color={Colors.primary} />
                          </TouchableOpacity>

                          <TouchableOpacity
                            style={styles.iconCircle}
                            onPress={() => toggleFavMutation.mutate(item.id)}
                          >
                            <Ionicons
                              name={item.is_favorite ? 'heart' : 'heart-outline'}
                              size={20}
                              color={item.is_favorite ? Colors.error : Colors.textMuted}
                            />
                          </TouchableOpacity>
                        </View>

                        <Text style={styles.meaningVi}>{item.meaning_vi}</Text>
                        <Text style={styles.exampleText}>"{item.example_en}"</Text>

                        <View style={styles.cardActions}>
                          <Text style={styles.topicChip}>{item.topic_title || 'Vocabulary'}</Text>
                          <TouchableOpacity
                            style={styles.flashcardLink}
                            onPress={() => router.push(`/vocabulary/${item.topic_id}`)}
                          >
                            <Text style={styles.flashcardLinkText}>Open Flashcards</Text>
                            <Ionicons name="arrow-forward" size={14} color={Colors.primary} />
                          </TouchableOpacity>
                        </View>
                      </View>
                    ))}
                  </View>
                )}

                {/* Free Dictionary API Result */}
                {searchData?.apiEntry ? (
                  <View style={styles.section}>
                    <Text style={styles.sectionLabel}>ONLINE DICTIONARY API</Text>
                    <View style={styles.wordCard}>
                      <View style={styles.wordCardTop}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.wordTitle}>{searchData.apiEntry.word}</Text>
                          {!!searchData.apiEntry.phonetic && (
                            <Text style={styles.phonetic}>{searchData.apiEntry.phonetic}</Text>
                          )}
                        </View>

                        <TouchableOpacity
                          style={styles.iconCircle}
                          onPress={() => speakEnglish(searchData.apiEntry!.word, 0.85)}
                        >
                          <Ionicons name="volume-high" size={20} color={Colors.primary} />
                        </TouchableOpacity>

                        <TouchableOpacity
                          style={styles.saveBtn}
                          onPress={handleSaveApiEntry}
                          disabled={saveWordMutation.isPending}
                        >
                          <Ionicons name="bookmark-outline" size={16} color={Colors.white} />
                          <Text style={styles.saveBtnText}>Save</Text>
                        </TouchableOpacity>
                      </View>

                      {searchData.apiEntry.meanings.map((m, mIdx) => (
                        <View key={mIdx} style={styles.meaningBlock}>
                          <Text style={styles.posTag}>{m.partOfSpeech}</Text>
                          {m.definitions.map((d, dIdx) => (
                            <View key={dIdx} style={styles.defRow}>
                              <Text style={styles.defText}>
                                • {d.definition}
                              </Text>
                              {!!d.example && (
                                <TouchableOpacity
                                  onPress={() => speakEnglish(d.example!, 0.9)}
                                  style={styles.exampleListenRow}
                                >
                                  <Ionicons
                                    name="volume-medium-outline"
                                    size={14}
                                    color={Colors.primary}
                                  />
                                  <Text style={styles.exampleText}> "{d.example}"</Text>
                                </TouchableOpacity>
                              )}
                            </View>
                          ))}
                        </View>
                      ))}
                    </View>
                  </View>
                ) : (
                  (!searchData?.localMatches || searchData.localMatches.length === 0) && (
                    <View style={styles.emptyCard}>
                      <Ionicons name="help-circle-outline" size={40} color={Colors.textMuted} />
                      <Text style={styles.emptyTitle}>No results for "{submittedQuery}"</Text>
                      <Text style={styles.emptyDesc}>
                        Try checking the spelling or search another English word.
                      </Text>
                    </View>
                  )
                )}
              </View>
            )}
          </View>
        )}

        {/* TAB 2: FAVORITES */}
        {activeTab === 'favorites' && (
          <View>
            {isFavLoading ? (
              <ActivityIndicator color={Colors.primary} />
            ) : !favorites || favorites.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons name="heart-outline" size={44} color={Colors.textMuted} />
                <Text style={styles.emptyTitle}>No Favorite Words Yet</Text>
                <Text style={styles.emptyDesc}>
                  Tap the heart icon on Flashcards or save words from Dictionary search.
                </Text>
              </View>
            ) : (
              favorites.map((fav) => (
                <View key={fav.id} style={styles.wordCard}>
                  <View style={styles.wordCardTop}>
                    <View style={{ flex: 1 }}>
                      <View style={styles.wordHeaderRow}>
                        <Text style={styles.wordTitle}>{fav.word}</Text>
                        <Text style={styles.posTag}>{fav.part_of_speech}</Text>
                      </View>
                      <Text style={styles.phonetic}>{fav.phonetic}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.iconCircle}
                      onPress={() => speakEnglish(fav.word, 0.85)}
                    >
                      <Ionicons name="volume-high" size={20} color={Colors.primary} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.iconCircle}
                      onPress={() => toggleFavMutation.mutate(fav.id)}
                    >
                      <Ionicons name="heart" size={20} color={Colors.error} />
                    </TouchableOpacity>
                  </View>
                  <Text style={styles.meaningVi}>{fav.meaning_vi}</Text>
                  <View style={styles.cardActions}>
                    <Text style={styles.learnedStatus}>
                      {fav.is_learned ? '✓ Mastered' : 'In progress'}
                    </Text>
                    <TouchableOpacity
                      style={styles.flashcardLink}
                      onPress={() => router.push(`/vocabulary/${fav.topic_id}`)}
                    >
                      <Text style={styles.flashcardLinkText}>Practice</Text>
                      <Ionicons name="arrow-forward" size={14} color={Colors.primary} />
                    </TouchableOpacity>
                  </View>
                </View>
              ))
            )}
          </View>
        )}

        {/* TAB 3: SEARCH HISTORY */}
        {activeTab === 'history' && (
          <View>
            {history && history.length > 0 && (
              <View style={styles.historyHeader}>
                <Text style={styles.sectionLabel}>RECENT SEARCHES</Text>
                <TouchableOpacity onPress={() => clearHistoryMutation.mutate()}>
                  <Text style={styles.clearBtn}>Clear All</Text>
                </TouchableOpacity>
              </View>
            )}

            {isHistoryLoading ? (
              <ActivityIndicator color={Colors.primary} />
            ) : !history || history.length === 0 ? (
              <View style={styles.emptyCard}>
                <Ionicons name="time-outline" size={44} color={Colors.textMuted} />
                <Text style={styles.emptyTitle}>Search History Empty</Text>
                <Text style={styles.emptyDesc}>
                  Words you look up in the Dictionary will appear here.
                </Text>
              </View>
            ) : (
              history.map((h) => (
                <TouchableOpacity
                  key={h.id}
                  style={styles.historyItem}
                  onPress={() => handleSearch(h.word)}
                >
                  <View style={styles.historyIcon}>
                    <Ionicons name="time-outline" size={18} color={Colors.primary} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <View style={styles.wordHeaderRow}>
                      <Text style={styles.historyWord}>{h.word}</Text>
                      {!!h.phonetic && <Text style={styles.historyPhonetic}>{h.phonetic}</Text>}
                    </View>
                    {!!h.meaning && (
                      <Text style={styles.historyMeaning} numberOfLines={1}>
                        {h.meaning}
                      </Text>
                    )}
                  </View>
                  <TouchableOpacity
                    style={styles.iconCircle}
                    onPress={() => speakEnglish(h.word, 0.85)}
                  >
                    <Ionicons name="volume-high-outline" size={18} color={Colors.primary} />
                  </TouchableOpacity>
                </TouchableOpacity>
              ))
            )}
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background
  },
  searchHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    gap: 10
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surfaceAlt,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44
  },
  searchInput: {
    flex: 1,
    fontSize: 14,
    color: Colors.text,
    marginLeft: 8
  },
  searchBtn: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 16,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center'
  },
  searchBtnText: {
    color: Colors.white,
    fontWeight: '700',
    fontSize: 14
  },
  tabRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: Colors.surface,
    gap: 8
  },
  tabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 18,
    backgroundColor: Colors.surfaceAlt,
    gap: 5
  },
  tabPillActive: {
    backgroundColor: Colors.primary
  },
  tabText: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary
  },
  tabTextActive: {
    color: Colors.white
  },
  content: {
    padding: 16,
    paddingBottom: 40
  },
  centerBox: {
    alignItems: 'center',
    paddingVertical: 40
  },
  loadingText: {
    marginTop: 12,
    fontSize: 13,
    color: Colors.textSecondary
  },
  emptyCard: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    padding: 28,
    alignItems: 'center',
    marginTop: 12
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: Colors.text,
    marginTop: 12
  },
  emptyDesc: {
    fontSize: 13,
    color: Colors.textSecondary,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 19
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 16
  },
  sampleChip: {
    backgroundColor: Colors.primaryLight,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12
  },
  sampleChipText: {
    color: Colors.primary,
    fontWeight: '700',
    fontSize: 12
  },
  section: {
    marginBottom: 20
  },
  sectionLabel: {
    fontSize: 11,
    fontWeight: '800',
    color: Colors.textMuted,
    letterSpacing: 0.6,
    marginBottom: 10
  },
  wordCard: {
    backgroundColor: Colors.surface,
    borderRadius: 18,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.04,
    shadowRadius: 6,
    elevation: 2
  },
  wordCardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8
  },
  wordHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8
  },
  wordTitle: {
    fontSize: 20,
    fontWeight: '800',
    color: Colors.text
  },
  posTag: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.primary,
    backgroundColor: Colors.primaryLight,
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    alignSelf: 'flex-start'
  },
  phonetic: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontStyle: 'italic',
    marginTop: 2
  },
  iconCircle: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Colors.surfaceAlt,
    alignItems: 'center',
    justifyContent: 'center'
  },
  saveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primary,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    gap: 4
  },
  saveBtnText: {
    color: Colors.white,
    fontSize: 12,
    fontWeight: '700'
  },
  meaningVi: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.text,
    marginBottom: 6
  },
  exampleText: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontStyle: 'italic',
    lineHeight: 18
  },
  cardActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.border
  },
  topicChip: {
    fontSize: 11,
    color: Colors.textMuted,
    fontWeight: '600'
  },
  learnedStatus: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.success
  },
  flashcardLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4
  },
  flashcardLinkText: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.primary
  },
  meaningBlock: {
    marginTop: 12,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: Colors.border
  },
  defRow: {
    marginTop: 8
  },
  defText: {
    fontSize: 14,
    color: Colors.text,
    lineHeight: 20
  },
  exampleListenRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 4,
    paddingLeft: 8
  },
  historyHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8
  },
  clearBtn: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.error
  },
  historyItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
    gap: 12
  },
  historyIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center'
  },
  historyWord: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.text
  },
  historyPhonetic: {
    fontSize: 12,
    color: Colors.textMuted,
    fontStyle: 'italic'
  },
  historyMeaning: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2
  }
});
