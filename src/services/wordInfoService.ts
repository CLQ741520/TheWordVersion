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

const WORDS_BATCH_SIZE = 150;
const WORDS_BATCH_CONCURRENCY = 2;

async function fetchWordInfoBatch(words: string[]): Promise<WordInfo[]> {
  try {
    const response = await axios.get(`${API_BASE}/words`, {
      params: { words: words.join(',') },
      timeout: 120_000,
    });
    const data = response.data;
    return Array.isArray(data) ? data : [];
  } catch (error) {
    console.error('Failed to fetch word info:', error);
    return words.map((word) => ({ word, phonetic: '', translation: '' }));
  }
}

export async function fetchWordInfo(words: string[]): Promise<WordInfo[]> {
  // 去重但保留顺序：识别结果常包含重复词，避免重复查询与重复超时。
  const unique = Array.from(new Set(words.map((word) => word.trim()).filter(Boolean)));
  if (unique.length === 0) return [];

  const batches: string[][] = [];
  for (let i = 0; i < unique.length; i += WORDS_BATCH_SIZE) {
    batches.push(unique.slice(i, i + WORDS_BATCH_SIZE));
  }

  const results: WordInfo[] = [];
  for (let i = 0; i < batches.length; i += WORDS_BATCH_CONCURRENCY) {
    const group = batches.slice(i, i + WORDS_BATCH_CONCURRENCY);
    const settled = await Promise.all(group.map((batch) => fetchWordInfoBatch(batch)));
    for (const batchResult of settled) results.push(...batchResult);
  }
  return results;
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
