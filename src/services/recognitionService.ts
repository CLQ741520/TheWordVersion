import axios from "axios";

import { API_BASE } from "@/services/config";
import type {
  RecognitionDetail,
  RecognitionListItem,
  RecognitionListResponse,
  RecognitionWordItem,
  RecognitionWordsResponse,
} from "@/types/recognition";

const UNSUPPORTED_SERVER = "当前服务端版本不支持识别历史，请部署新版后端服务";

function toErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const message = error.response?.data?.error;
    if (typeof message === "string" && message) return message;
    return fallback;
  }
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

function parseListResponse(data: unknown): RecognitionListResponse {
  const value = data as Partial<RecognitionListResponse> | null;
  if (!value || !Array.isArray(value.items)) {
    throw new Error(UNSUPPORTED_SERVER);
  }
  return {
    items: value.items,
    total: typeof value.total === "number" ? value.total : value.items.length,
    page: typeof value.page === "number" ? value.page : 1,
    pageSize: typeof value.pageSize === "number" ? value.pageSize : value.items.length,
  };
}

function parseDetailResponse(data: unknown): RecognitionDetail {
  const value = data as Partial<RecognitionDetail> | null;
  if (!value || typeof value.id !== "number" || !Array.isArray(value.words)) {
    throw new Error(UNSUPPORTED_SERVER);
  }
  return value as RecognitionDetail;
}

export type RecognitionRange = "today" | "week" | "month";

export interface RecognitionQuery {
  q?: string;
  range?: RecognitionRange;
  page?: number;
  pageSize?: number;
}

export async function fetchRecognitionRecords(
  query: RecognitionQuery = {}
): Promise<RecognitionListResponse> {
  try {
    const response = await axios.get(`${API_BASE}/recognition`, {
      params: {
        q: query.q || undefined,
        range: query.range || undefined,
        page: query.page ?? 1,
        pageSize: query.pageSize ?? 20,
      },
    });
    return parseListResponse(response.data);
  } catch (error) {
    throw new Error(toErrorMessage(error, "获取识别历史失败"));
  }
}

/** 分页拉取全部识别历史，用于导出 */
export async function fetchAllRecognitionRecords(
  query: Omit<RecognitionQuery, "page" | "pageSize"> = {}
): Promise<RecognitionListItem[]> {
  const pageSize = 100;
  let page = 1;
  let all: RecognitionListItem[] = [];
  for (;;) {
    const result = await fetchRecognitionRecords({ ...query, page, pageSize });
    all = all.concat(result.items);
    if (result.items.length === 0 || all.length >= result.total) break;
    page += 1;
  }
  return all;
}

/** 拉取识别历史中的全部单词明细（含音标、中译），用于导出 */
export async function fetchRecognitionWords(
  query: Omit<RecognitionQuery, "page" | "pageSize"> = {}
): Promise<RecognitionWordItem[]> {
  try {
    const response = await axios.get(`${API_BASE}/recognition/words`, {
      params: { q: query.q || undefined, range: query.range || undefined },
    });
    const value = response.data as Partial<RecognitionWordsResponse> | null;
    if (!value || !Array.isArray(value.items)) {
      throw new Error(UNSUPPORTED_SERVER);
    }
    return value.items;
  } catch (error) {
    throw new Error(toErrorMessage(error, "获取识别单词失败"));
  }
}

export async function fetchRecognitionDetail(id: number): Promise<RecognitionDetail> {
  try {
    const response = await axios.get(`${API_BASE}/recognition/${id}`);
    return parseDetailResponse(response.data);
  } catch (error) {
    throw new Error(toErrorMessage(error, "获取识别详情失败"));
  }
}

export async function renameRecognitionRecord(
  id: number,
  name: string
): Promise<{ imageName: string }> {
  try {
    const response = await axios.patch(`${API_BASE}/recognition/${id}`, { name });
    return { imageName: String(response.data?.imageName ?? name) };
  } catch (error) {
    throw new Error(toErrorMessage(error, "重命名识别记录失败"));
  }
}

export async function deleteRecognitionRecord(id: number): Promise<void> {
  try {
    await axios.delete(`${API_BASE}/recognition/${id}`);
  } catch (error) {
    throw new Error(toErrorMessage(error, "删除识别记录失败"));
  }
}
