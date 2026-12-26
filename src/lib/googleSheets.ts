/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { GradeSubject, SemesterGPA } from '../types';
import { authenticatedGoogleFetch } from './firebase';

const API_BASE = 'https://sheets.googleapis.com/v4/spreadsheets';

// Helper to make Google Sheets API requests
async function sheetsApiCall(
  spreadsheetId: string,
  endpoint: string,
  uid: string,
  options: RequestInit = {}
) {
  const response = await authenticatedGoogleFetch(`${API_BASE}/${spreadsheetId}${endpoint}`, uid, options);

  if (!response.ok) {
    const errorText = await response.text();
    console.error(`Google Sheets API Error on ${endpoint}:`, errorText);
    throw new Error(`Google Sheets API Error: ${response.status} ${response.statusText}`);
  }

  if (response.status === 204) return null;
  return response.json();
}

// Convert string with comma decimal separator to JS float
function parseVietnameseFloat(val: any): number {
  if (val === undefined || val === null || val === '') return 0;
  const str = String(val).trim().replace(',', '.');
  const parsed = parseFloat(str);
  return isNaN(parsed) ? 0 : parsed;
}

// Fetch grades data from Google Sheets (A2:M100)
export async function fetchGradesFromGoogle(
  spreadsheetId: string,
  uid: string
): Promise<{ 
  subjects: GradeSubject[];
  signature: string;
  semesterGpaList: SemesterGPA[]; 
  cpaOverall: number;
  passedCredits: number;
  totalCredits: number;
}> {
  try {
    // Read range A2:M100 which covers subjects and GPA/CPA summary starting from row 2
    const data = await sheetsApiCall(spreadsheetId, '/values/A2:M100', uid);
    const rows: string[][] = data.values || [];

    const subjects: GradeSubject[] = [];
    const semesterGpaList: SemesterGPA[] = [];

    // Parse CPA Overall from cell M4 or L4 (row 4 -> rows[2] in A2 range)
    const cpaOverall = rows[2] && rows[2][12] ? parseVietnameseFloat(rows[2][12]) : (rows[2] && rows[2][11] ? parseVietnameseFloat(rows[2][11]) : 0);

    // Parse J27 (passed credits X) and K27 (total credits Y) -> index 25 in A2 range
    let passedCredits = 0;
    let totalCredits = 0;

    if (rows[25]) {
      passedCredits = parseVietnameseFloat(rows[25][9]);
      totalCredits = parseVietnameseFloat(rows[25][10]);
    }

    // Fallback: If rows[25] is empty, search rows 20 to 35 for row containing credits
    if (passedCredits === 0 && totalCredits === 0) {
      for (let r = 20; r < Math.min(rows.length, 35); r++) {
        const valJ = parseVietnameseFloat(rows[r]?.[9]);
        const valK = parseVietnameseFloat(rows[r]?.[10]);
        if (valJ > 0 || valK > 0) {
          passedCredits = valJ;
          totalCredits = valK;
          break;
        }
      }
    }

    rows.forEach((row, index) => {
      const lineNum = index + 2; // Row number in sheet (starts at row 2)

      // 1. Parse Subject Gradebook (Columns A to H)
      const semester = row[0]?.trim() || '';
      const name = row[1]?.trim() || '';
      const credits = parseInt(row[2]?.trim() || '0', 10);
      const processWeight = parseVietnameseFloat(row[3]);
      const processScore = parseVietnameseFloat(row[4]);
      const finalScore = parseVietnameseFloat(row[5]);
      const letterGrade = row[6]?.trim() || '';
      const gpaScale4 = parseVietnameseFloat(row[7]);

      // Only import row as a subject if it has a valid semester and name
      if (semester && name) {
        subjects.push({
          id: `grade_subj_${lineNum}`,
          semester,
          name,
          credits: isNaN(credits) ? 0 : credits,
          processWeight,
          processScore,
          finalScore,
          letterGrade,
          gpaScale4
        });
      }

      // 2. Parse Semester Summary table starting at Row 4 (index 2):
      // - Column J (index 9): Semester name (e.g. 2024.1, starting at J4)
      // - Column K (index 10): Total credits per semester starting at K4
      // - Column L (index 11): Semester GPA starting at L4
      // - Column M (index 12): CPA per semester
      if (index >= 2 && index <= 50) {
        const semName = row[9]?.trim() || '';
        const semCredits = parseVietnameseFloat(row[10]); // Column K (index 10) starting from K4
        const gpa = parseVietnameseFloat(row[11]);        // Column L (index 11) starting from L4
        const cpa = row[12] ? parseVietnameseFloat(row[12]) : 0;

        // Strictly check if semName matches a valid semester pattern (e.g., 2024.1, 2024.2)
        const isSemesterName = /^\d{4}\.\d+$/.test(semName);

        if (semName && isSemesterName && (gpa > 0 || semCredits > 0 || cpa > 0)) {
          semesterGpaList.push({
            semester: semName,
            gpa,
            cpa,
            credits: semCredits
          });
        }
      }
    });

    const signature = JSON.stringify(rows.map(row => row.slice(0, 6)).filter(row => row.some(Boolean)));
    return { subjects, semesterGpaList, cpaOverall, passedCredits, totalCredits, signature };
  } catch (error) {
    console.error('fetchGradesFromGoogle error:', error);
    throw error;
  }
}

// A single atomic values.batchUpdate replaces A:F and clears stale trailing rows.
// RAW preserves text (including leading '=') and writes scores as numbers in any locale.
export async function saveGradesToGoogle(spreadsheetId: string, uid: string, subjects: GradeSubject[]) {
  if (subjects.length > 99) throw new Error('Bảng điểm chỉ hỗ trợ tối đa 99 học phần.');
  const values = Array.from({ length: 99 }, (_, i) => {
    const s = subjects[i];
    return s ? [s.semester, s.name, s.credits, s.processWeight, s.processScore, s.finalScore] : Array(6).fill('');
  });
  await sheetsApiCall(spreadsheetId, '/values:batchUpdate', uid, {
    method: 'POST',
    body: JSON.stringify({ valueInputOption: 'RAW', data: [{ range: 'A2:F100', values }] })
  });
}

export async function syncGrades(uid: string, rawId: string, subjects: GradeSubject[], dirty: boolean, manual: boolean,
  current: () => boolean) {
  const id = rawId.match(/\/spreadsheets\/d\/([\w-]+)/)?.[1] || rawId.trim();
  if (!/^[\w-]+$/.test(id)) throw new Error('ID Google Sheets không hợp lệ.');
  const key = 'hf_sheet_base:' + uid + ':' + id;
  const base = localStorage.getItem(key);
  let remote = await fetchGradesFromGoogle(id, uid);
  if (!current()) return;
  if (dirty) {
    if (base !== remote.signature && (base !== null || remote.signature !== '[]')) {
      if (!manual) throw new Error('Bảng điểm khác bản trên Google. Mở Điểm số và bấm đồng bộ để chọn bản cần giữ.');
      if (!confirm('Dữ liệu Google Sheets khác bản đã lưu. Ghi đè vùng A2:F100 bằng điểm trên máy? Nhấn Hủy để giữ nguyên cả hai bản.')) {
        if (!confirm('Thay bản trên máy bằng Google Sheets? Nhấn Hủy để hoãn đồng bộ.')) throw new Error('Đã hoãn đồng bộ điểm.');
        dirty = false;
      }
    }
    if (dirty) {
      if (!current()) return;
      await saveGradesToGoogle(id, uid, subjects);
      remote = await fetchGradesFromGoogle(id, uid);
      if (remote.subjects.length !== subjects.length) throw new Error('Chưa xác nhận được dữ liệu đã ghi trên Sheets.');
    }
  } else if (!remote.subjects.length && subjects.length && (!manual || !confirm('Google Sheets đang trống. Xóa bảng điểm trên máy?'))) {
    throw new Error('Google Sheets trống. Giữ nguyên điểm trên máy.');
  }
  localStorage.setItem(key, remote.signature);
  return current() ? remote : undefined;
}
