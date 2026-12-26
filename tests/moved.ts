import { readFileSync } from 'node:fs';

/** 這一頁只負責轉到別的網址 (歌湊齊之後, 留席的舊網址: src/pages/live/partial/[moved].astro), 沒有自己的內容 */
export const isMoved = (file: string) => readFileSync(file, 'utf-8').includes('http-equiv="refresh"');
