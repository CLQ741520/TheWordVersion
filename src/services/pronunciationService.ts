import axios from "axios";

import { API_BASE } from "@/services/config";

export interface PronunciationAssessment {
  score: number;
  accuracy: number;
  rejected: boolean;
}

/** 把录音 Blob 解码并重采样为 16kHz / 16bit / 单声道 PCM，再转 base64 */
async function blobToPcm16kBase64(blob: Blob): Promise<string> {
  const arrayBuffer = await blob.arrayBuffer();
  const audioContext = new AudioContext();
  try {
    const decoded = await audioContext.decodeAudioData(arrayBuffer.slice(0));
    const targetRate = 16000;
    const frames = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, frames, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start(0);
    const rendered = await offline.startRendering();
    const channel = rendered.getChannelData(0);
    const pcm = new Int16Array(channel.length);
    for (let i = 0; i < channel.length; i += 1) {
      const sample = Math.max(-1, Math.min(1, channel[i]));
      pcm[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
    }

    const bytes = new Uint8Array(pcm.buffer);
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary);
  } finally {
    await audioContext.close().catch(() => {});
  }
}

/** 上传录音到自有服务端，由服务端调用讯飞语音评测，返回 0–100 分 */
export async function assessPronunciation(
  blob: Blob,
  text: string
): Promise<PronunciationAssessment> {
  const pcmBase64 = await blobToPcm16kBase64(blob);
  const response = await axios.post(
    `${API_BASE}/pronunciation`,
    { text, pcmBase64 },
    { timeout: 30_000 }
  );
  const data = response.data as Partial<PronunciationAssessment>;
  return {
    score: Math.max(0, Math.min(100, Math.round(Number(data.score) || 0))),
    accuracy: Math.max(0, Math.min(100, Math.round(Number(data.accuracy) || 0))),
    rejected: Boolean(data.rejected),
  };
}
