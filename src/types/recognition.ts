export interface RecognitionListItem {
  id: number;
  image_name: string;
  image_size: number;
  status: string;
  error_message: string;
  created_at: string;
  word_count: number;
}

export interface RecognitionListResponse {
  items: RecognitionListItem[];
  total: number;
  page: number;
  pageSize: number;
}

export interface RecognitionWord {
  word: string;
  inWordbook: boolean;
}

/** 识别历史中的单词明细（导出用，带音标与中译） */
export interface RecognitionWordItem {
  recordId: number;
  imageName: string;
  createdAt: string;
  word: string;
  phonetic: string;
  translation: string;
}

export interface RecognitionWordsResponse {
  items: RecognitionWordItem[];
  total: number;
}

export interface RecognitionDetail {
  id: number;
  imageName: string;
  imageSize: number;
  status: string;
  errorMessage: string;
  createdAt: string;
  words: RecognitionWord[];
}
