import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { ExportResult, IFileExportService } from './interfaces';

/**
 * Web: triggers a normal file download.
 * Android/iOS (Capacitor): writes the file to the app cache and opens the system
 * share sheet, so the tester can e-mail it, save it to Files/Drive, etc.
 */
export class FileExportService implements IFileExportService {
  async exportText(fileName: string, mimeType: string, text: string): Promise<ExportResult> {
    try {
      if (Capacitor.isNativePlatform()) {
        const written = await Filesystem.writeFile({ path: fileName, data: text, directory: Directory.Cache, encoding: Encoding.UTF8 });
        await Share.share({ title: fileName, url: written.uri, dialogTitle: fileName });
        return 'shared';
      }
      const url = URL.createObjectURL(new Blob([text], { type: mimeType }));
      const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return 'downloaded';
    } catch (err) {
      console.warn('Export failed', err);
      return 'failed';
    }
  }
}
