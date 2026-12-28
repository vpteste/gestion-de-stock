export type CsvCell = string | number | boolean | null | undefined;

export function detectDelimiter(text: string): string {
  const firstLine = text.replace(/^\uFEFF/, '').split(/\r\n|\n|\r/, 1)[0] ?? '';
  const counts: Record<string, number> = { ';': 0, ',': 0, '\t': 0 };
  let inQuotes = false;
  for (let i = 0; i < firstLine.length; i++) {
    const char = firstLine[i];
    if (char === '"') {
      if (inQuotes && firstLine[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (!inQuotes && char in counts) {
      counts[char]++;
    }
  }
  let best = ',';
  let bestCount = 0;
  for (const delimiter of [';', ',', '\t']) {
    if (counts[delimiter] > bestCount) {
      best = delimiter;
      bestCount = counts[delimiter];
    }
  }
  return best;
}

export interface CsvRecord {
  /** Numéro de ligne physique (1-based) où commence l'enregistrement. */
  line: number;
  cells: string[];
}

/** Analyse le CSV en conservant le numéro de ligne d'origine de chaque enregistrement. */
export function parseCsvRecords(text: string, delimiter?: string): CsvRecord[] {
  const input = text.replace(/^\uFEFF/, '');
  const sep = delimiter ?? detectDelimiter(input);
  const records: CsvRecord[] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  let line = 1;
  let recordLine = 1;
  let recordStarted = false;

  const pushField = () => {
    row.push(field);
    field = '';
  };
  const pushRow = () => {
    pushField();
    records.push({ line: recordLine, cells: row });
    row = [];
    recordStarted = false;
  };

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (inQuotes) {
      if (char === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        if (char === '\n') line++;
        field += char;
      }
      continue;
    }
    if (!recordStarted) {
      recordLine = line;
      recordStarted = true;
    }
    if (char === '"' && field === '') {
      inQuotes = true;
    } else if (char === sep) {
      pushField();
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && input[i + 1] === '\n') i++;
      // Une ligne vide ne démarre pas d'enregistrement.
      if (row.length === 0 && field === '') {
        recordStarted = false;
      } else {
        pushRow();
      }
      line++;
    } else {
      field += char;
    }
  }
  if (field !== '' || row.length > 0) pushRow();
  return records;
}

export function parseCsv(text: string, delimiter?: string): string[][] {
  return parseCsvRecords(text, delimiter).map((record) => record.cells);
}

function serializeCell(value: CsvCell, delimiter: string): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  let text = value;
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (text.includes(delimiter) || text.includes('"') || /[\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function toCsv(rows: CsvCell[][], delimiter = ';'): string {
  return `\uFEFF${rows.map((row) => row.map((cell) => serializeCell(cell, delimiter)).join(delimiter)).join('\r\n')}\r\n`;
}
