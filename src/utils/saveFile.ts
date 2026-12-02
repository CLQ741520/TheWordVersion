import { Capacitor } from "@capacitor/core";
import { Directory, Filesystem } from "@capacitor/filesystem";
import { Share } from "@capacitor/share";
import * as XLSX from "xlsx-js-style";

/** 是否运行在 Android / iOS 原生壳里（Capacitor） */
export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

/**
 * 保存 Excel 工作簿。
 * - Web / Electron：走浏览器下载（XLSX.writeFile）
 * - Android / iOS：先写入应用缓存目录，再打开系统分享/保存面板，
 *   由用户在面板里选择保存位置或目标应用（系统面板即授权环节）
 */
export async function saveWorkbook(
  workbook: XLSX.WorkBook,
  fileName: string
): Promise<void> {
  if (!isNativeApp()) {
    XLSX.writeFile(workbook, fileName);
    return;
  }

  const base64 = XLSX.write(workbook, { bookType: "xlsx", type: "base64" }) as string;
  const { uri } = await Filesystem.writeFile({
    path: fileName,
    data: base64,
    directory: Directory.Cache,
  });

  const canShare = await Share.canShare();
  if (!canShare.value) {
    throw new Error("当前设备不支持系统分享，请改用其他方式导出");
  }

  await Share.share({
    title: fileName,
    url: uri,
    dialogTitle: "保存或分享表格",
  });
}
