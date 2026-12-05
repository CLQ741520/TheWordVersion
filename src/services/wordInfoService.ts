import axios from 'axios';

import { API_BASE } from '@/services/config';

export interface WordInfo {
  id?: number;
  word: string;
  phonetic: string;
  /** 英式音标；与美式音标不同时前端才显示发音切换 */
  phoneticUK?: string;
  phoneticUS?: string;
  translation: string;
  created_at?: Date;
}

export async function fetchWordInfo(words: string[]): Promise<WordInfo[]> {
  if (words.length === 0) return [];
  
  try {
    const response = await axios.get(`${API_BASE}/words`, {
      params: { words: words.join(',') },
    });
    return response.data;
  } catch (error) {
    console.error('Failed to fetch word info:', error);
    return words.map(word => ({ word, phonetic: '', translation: '' }));
  }
}

export async function saveWordInfo(wordInfo: WordInfo): Promise<void> {
  try {
    await axios.post(`${API_BASE}/words`, [wordInfo]);
  } catch (error) {
    console.error('Failed to save word info:', error);
  }
}

export async function saveWordInfos(wordInfos: WordInfo[]): Promise<void> {
  try {
    await axios.post(`${API_BASE}/words`, wordInfos);
  } catch (error) {
    console.error('Failed to save word infos:', error);
  }
}
