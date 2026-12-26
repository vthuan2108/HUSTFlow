import { useEffect, useMemo, useRef, useState } from 'react';
import { FileSpreadsheet, X } from 'lucide-react';
import type { CalendarEvent } from '../types';
import { classEvents, googleClassId, classCalendarName, getHours, parseTimetable, validMonday, type Catalog } from '../lib/timetable';

interface Props {
  existing: CalendarEvent[];
  onClose: () => void;
  onAdd: (events: CalendarEvent[]) => void;
}

const cacheKey = 'hustflow-timetable-v1';
const source = './timetable.json';
const knownMondays: Record<string, string> = {
  // https://hust.edu.vn/uploads/sys/sinh-vien/2026_06/01.1ke-hoach-nam-hoc-2026-2027_18062026_phu-luc.pdf
  '2026': '2026-08-31'
};
const dateLabel = (event: CalendarEvent) =>
  event.start.dateTime!.slice(0, 10).split('-').reverse().join('/');

function firstMonday(term: string) {
  return localStorage.getItem('hustflow.monday.' + term) || knownMondays[term.slice(0, 4)] || '';
}

async function loadCatalog() {
  const saved = 'caches' in window ? await caches.open(cacheKey).then(cache => cache.match(source)).catch(() => undefined) : undefined;
  const response = saved || await fetch(source);
  if (!response.ok) throw new Error();
  return { data: await response.json() as Catalog, custom: !!saved };
}

export default function ClassImport({ existing, onClose, onAdd }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [catalog, setCatalog] = useState<Catalog>();
  const [custom, setCustom] = useState(false);
  const [monday, setMonday] = useState('');
  const [codes, setCodes] = useState('');
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  function applyCatalog(data: Catalog, isCustom: boolean) {
    const date = firstMonday(data.term);
    setCatalog(data);
    setMonday(date);
    setCustom(isCustom);
  }

  useEffect(() => {
    dialog.current?.showModal();
    let active = true;
    loadCatalog().then(({ data, custom }) => {
      if (active) applyCatalog(data, custom);
    }).catch(() => {
      if (active) setError('Chưa tải được thời khóa biểu. Bạn có thể chọn file Excel bên dưới.');
    }).finally(() => { if (active) setBusy(false); });
    return () => { active = false; };
  }, []);

  async function changeFile(file?: File) {
    setBusy(true);
    setError('');
    try {
      if (!file) {
        await caches.delete(cacheKey);
        const data = await loadCatalog();
        applyCatalog(data.data, data.custom);
      } else {
        if (file.size > 15 * 1024 * 1024) throw new Error('Vui lòng chọn file .xlsx dưới 15 MB.');
        const { default: read } = await import('read-excel-file');
        const data = parseTimetable(await read(file));
        applyCatalog(data, true);
        try {
          const cache = await caches.open(cacheKey);
          await cache.put(source, new Response(JSON.stringify(data)));
        } catch { setError('Đã đọc file nhưng trình duyệt không thể lưu cho lần sau.'); }
      }
    } catch (err) {
      setError(err instanceof Error ? 'Không đổi được thời khóa biểu. ' + err.message : 'Không đọc được file .xlsx.');
    } finally { setBusy(false); }
  }

  const keys = useMemo(() => [...new Set(codes.toUpperCase().split(/[\s,;]+/).filter(Boolean))], [codes]);
  const results = useMemo(() => catalog ? keys.map(code => classEvents(catalog, code, monday)) : [], [catalog, keys, monday]);
  const ids = new Set(existing.map(event => event.id));
  const all = results.flatMap(result => result.events);
  const isNew = (event: CalendarEvent) => !ids.has(event.id) && !ids.has(googleClassId(event.id));
  const pending = all.filter(isNew).sort((a, b) => a.start.dateTime!.localeCompare(b.start.dateTime!));
  const complete = validMonday(monday);
  const paired = [...new Set(results.flatMap(result => result.meetings.map(m => m.paired)))]
    .filter(code => code && !keys.includes(code) && catalog && Object.hasOwn(catalog.classes, code));

  return (
    <dialog ref={dialog} onCancel={onClose} aria-labelledby="class-title"
      className="m-auto w-[min(94vw,560px)] max-h-[90dvh] rounded-2xl bg-white text-[#312c27] shadow-xl backdrop:bg-stone-950/35">
      <form className="p-4 sm:p-6 flex flex-col gap-4 text-sm" onSubmit={e => {
        e.preventDefault();
        if (!catalog || !pending.length || busy || !complete) return;
        localStorage.setItem('hustflow.monday.' + catalog.term, monday);
        onAdd(pending);
      }}>
        <div className="flex items-center justify-between">
          <h2 id="class-title" className="font-bold text-lg">Thêm lớp học</h2>
          <button type="button" aria-label="Đóng" className="p-2 cursor-pointer" onClick={onClose}><X size={18} /></button>
        </div>
        <div className="rounded-xl border border-[#e8e3da] bg-[#faf8f5] p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-[13px]">{busy ? 'Đang đọc lịch học…' : catalog ? 'Học kỳ ' + catalog.term : 'Thời khóa biểu'}</strong>
            <input hidden ref={input} type="file" accept=".xlsx" onChange={e => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (file) changeFile(file);
            }} />
            <button type="button" className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#2E6930] cursor-pointer"
              disabled={busy} onClick={() => input.current?.click()}>
              <FileSpreadsheet size={16} /> {catalog ? 'Đổi file Excel' : 'Chọn file Excel'}
            </button>
          </div>
          {custom && <button type="button" disabled={busy} onClick={() => changeFile()} className="underline text-xs cursor-pointer">Dùng lại file mặc định</button>}
          {catalog && <label className="flex items-center flex-wrap gap-1.5 justify-between text-xs text-[#625b53]">
            Thứ Hai tuần 1 của năm học
            <input type="date" required className="bg-white p-1.5 rounded-lg border border-[#e4ded5] text-[#312c27]"
              value={monday} onChange={e => setMonday(e.target.value)} />
          </label>}
          {catalog && !complete && <p className="text-xs text-[#9b431f]">Chọn ngày thứ Hai bắt đầu tuần 1 theo lịch năm học của trường.</p>}
          {error && <p role="alert" className="text-xs text-red-700">{error}</p>}
        </div>
        <label className="font-semibold">Mã lớp học
          <input autoFocus className="block w-full rounded-xl border border-[#d9d4c9] p-3 mt-1.5 font-normal focus:outline-[#477044]"
            value={codes} onChange={e => setCodes(e.target.value)} placeholder="Ví dụ 180539, 178277" required />
          <span className="block font-normal text-xs text-[#6d665c] mt-1.5">Nhập một hoặc nhiều mã, cách nhau bằng dấu phẩy hoặc khoảng trắng.</span>
        </label>
        {!busy && results.length > 0 && (
          <div aria-live="polite" className="space-y-2 max-h-[30dvh] overflow-y-auto">
            {results.map(({code, meetings, warnings, events}) => (
              <div key={code} className="text-xs border-t border-[#ebe6dc] py-2 space-y-1">
                <p className="font-semibold text-sm break-words">{code} {meetings[0]?.name && ' · ' + meetings[0].name}</p>
                {meetings.map((m, i) => {
                  const hours = getHours(m.time);
                  if (m.cancelled || !hours || !m.day) return null;
                  return <p key={i} className="text-[#625b53] leading-relaxed">
                    {[m.type, m.day === 8 ? 'CN' : 'T' + m.day, hours.from + '–' + hours.to, m.room, 'Tuần ' + m.weeks.replace(/,+$/, '')].filter(Boolean).join(' · ')}
                  </p>;
                })}
                {events.length > 0 && <p className="text-[#2e6930]">{events.length} buổi · {events.filter(isNew).length} buổi mới</p>}
                {warnings.map(w => <p key={w} className="text-[#9b431f]">{w}</p>)}
              </div>
            ))}
            {paired.map(code => <button key={code} className="cursor-pointer text-xs underline mr-3 text-[#306041]"
              type="button" onClick={() => setCodes(codes + ', ' + code)}>+ Thêm lớp kèm {code}</button>)}
          </div>
        )}
        <div className="text-xs text-[#625b53] leading-relaxed">
          {pending.length ? 'Buổi đầu ngày ' + dateLabel(pending[0]) + '. ' : ''}
          {all.length > pending.length && 'Bỏ qua ' + (all.length - pending.length) + ' buổi đã có. '}
          Tất cả học kỳ dùng chung lịch <strong>{classCalendarName}</strong>. Sau khi thêm lớp, bấm “Đồng bộ Google Calendar” để lưu lên Google.
        </div>
        <button type="submit" disabled={busy || !pending.length || !complete}
          className="bg-[#2e6930] text-[#fff] rounded-xl p-3 font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed">
          {pending.length ? 'Thêm ' + pending.length + ' buổi vào lịch' : 'Thêm vào lịch'}
        </button>
      </form>
    </dialog>
  );
}
