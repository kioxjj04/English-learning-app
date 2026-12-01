import { apiClient } from './api';
import { DictionaryHistoryItem, DictionarySearchResponse } from '../types';

export const dictionaryService = {
  async search(query: string): Promise<DictionarySearchResponse> {
    const res = await apiClient.get<{ success: boolean; data: DictionarySearchResponse }>(
      '/dictionary/search',
      { params: { q: query } }
    );
    return res.data.data;
  },

  async getHistory(): Promise<DictionaryHistoryItem[]> {
    const res = await apiClient.get<{ success: boolean; data: DictionaryHistoryItem[] }>(
      '/dictionary/history'
    );
    return res.data.data;
  },

  async clearHistory(): Promise<void> {
    await apiClient.delete('/dictionary/history');
  },

  async saveWord(payload: {
    word: string;
    phonetic?: string;
    part_of_speech?: string;
    meaning_vi: string;
    example_en?: string;
    example_vi?: string;
    mark_favorite?: boolean;
  }): Promise<{ vocabularyId: number; topicId: number }> {
    const res = await apiClient.post<{
      success: boolean;
      data: { vocabularyId: number; topicId: number };
    }>('/dictionary/save', payload);
    return res.data.data;
  }
};
