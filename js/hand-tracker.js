/**
 * MediaPipe Hand Landmarker 封装。
 * 模型（hand_landmarker.task）与 WASM 运行库均从本地 vendor 目录加载。
 */
import { FilesetResolver, HandLandmarker } from '../vendor/mediapipe/vision_bundle.mjs';

async function fetchWithProgress(url, onProgress) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`模型资源请求失败（HTTP ${response.status}）`);
  const total = Number(response.headers.get('content-length')) || 0;
  if (!response.body || typeof response.body.getReader !== 'function') {
    const buffer = await response.arrayBuffer();
    onProgress?.(1);
    return new Uint8Array(buffer);
  }
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    if (total > 0) onProgress?.(Math.min(1, received / total));
  }
  const bytes = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  onProgress?.(1);
  return bytes;
}

export class HandTracker {
  constructor({ modelUrl, wasmBase, onProgress } = {}) {
    this.modelUrl = modelUrl || new URL('../vendor/models/hand_landmarker.task', import.meta.url).href;
    this.wasmBase = wasmBase || new URL('../vendor/mediapipe/wasm', import.meta.url).href.replace(/\/$/, '');
    this.onProgress = onProgress;
    this.landmarker = null;
    this.delegate = null;
    this.lastTimestamp = -1;
    this.lastVideoTime = -1;
    this.lastLandmarks = null;
    this.errorCount = 0;
  }

  async preload() {
    this.onProgress?.({ stage: 'model', percent: 2, text: '研墨 · 取来手势模型' });
    const modelBytes = await fetchWithProgress(this.modelUrl, (ratio) => {
      this.onProgress?.({
        stage: 'model',
        percent: Math.round(4 + ratio * 58),
        text: ratio < 1 ? `研墨 · 加载手势模型 ${Math.round(ratio * 100)}%` : '研墨 · 模型已就绪',
      });
    });

    this.onProgress?.({ stage: 'wasm', percent: 66, text: '研墨 · 唤醒推理引擎' });
    const fileset = await FilesetResolver.forVisionTasks(this.wasmBase);
    this.onProgress?.({ stage: 'init', percent: 82, text: '研墨 · 校准指尖感知' });

    const options = (delegate) => ({
      baseOptions: { modelAssetBuffer: modelBytes, delegate },
      runningMode: 'VIDEO',
      numHands: 1,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    });

    try {
      this.landmarker = await HandLandmarker.createFromOptions(fileset, options('GPU'));
      this.delegate = 'GPU';
    } catch (gpuError) {
      console.warn('[墨荷] GPU 推理不可用，自动切换 CPU：', gpuError);
      this.landmarker = await HandLandmarker.createFromOptions(fileset, options('CPU'));
      this.delegate = 'CPU';
    }
    this.onProgress?.({ stage: 'ready', percent: 92, text: `研墨 · 指尖感知已就绪（${this.delegate}）` });
    return this;
  }

  /**
   * 检测当前视频帧；同一视频帧不会重复推理。
   * @returns {Array<{x:number,y:number,z:number}>|null} 21 个归一化关键点
   */
  detect(video, timestampMs) {
    if (!this.landmarker || !video || video.readyState < 2 || !video.videoWidth) return this.lastLandmarks;
    if (video.currentTime === this.lastVideoTime) return this.lastLandmarks;
    this.lastVideoTime = video.currentTime;
    const ts = Math.max(Math.ceil(timestampMs), this.lastTimestamp + 1);
    this.lastTimestamp = ts;
    try {
      const result = this.landmarker.detectForVideo(video, ts);
      this.errorCount = 0;
      this.lastLandmarks = result?.landmarks?.[0] || null;
    } catch (error) {
      this.errorCount += 1;
      if (this.errorCount <= 3) console.warn('[墨荷] 手部推理异常：', error);
      this.lastLandmarks = null;
    }
    return this.lastLandmarks;
  }

  close() {
    try {
      this.landmarker?.close();
    } catch (error) {
      console.warn('[墨荷] 释放手部模型时出现异常：', error);
    }
    this.landmarker = null;
    this.lastLandmarks = null;
    this.lastVideoTime = -1;
  }
}
