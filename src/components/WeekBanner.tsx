import { useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { ImagePlus, Palette, X } from 'lucide-react';
const landscape = new URL('../week-landscape.svg', import.meta.url).href;

const key = 'hustflow.weekBackground';
const options = [
  { id: 'plain', title: 'Mặc định' },
  { id: 'hills', title: 'Đồi xanh' },
  { id: 'sunset', title: 'Chiều tà' },
  { id: 'mist', title: 'Sương sớm' }
];

function background(value: string): CSSProperties {
  if (value.startsWith('data:image/jpeg;base64,')) {
    return { backgroundImage: `linear-gradient(100deg,rgba(255,255,255,.97),rgba(255,255,255,.8) 42%,rgba(255,255,255,.35)),url("${value}")`,
      backgroundSize: 'cover', backgroundPosition: 'center' };
  }
  if (value === 'plain') return {};
  const tint = value === 'sunset' ? '#f2b188' : value === 'mist' ? '#b7d9ee' : 'transparent';
  const base = value === 'sunset' ? '#fff3e8' : value === 'mist' ? '#edf6fb' : '#f8f5e9';
  return {
    backgroundColor: base,
    backgroundImage: `linear-gradient(100deg,${base} 10%,transparent 82%),linear-gradient(${tint},${tint}),url("${landscape}")`,
    backgroundSize: 'cover,cover,auto 100%',
    backgroundPosition: 'right center', backgroundRepeat: 'no-repeat',
    backgroundBlendMode: 'normal,soft-light,normal'
  };
}

async function photo(file: File) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 12 * 1024 * 1024)
    throw new Error('Chọn ảnh JPG, PNG hoặc WebP tối đa 12 MB.');
  const image = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 1600 / image.width, 1000 / image.height);
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', .8);
  } finally { image.close(); }
}

export default function WeekBanner({ children }: { children: ReactNode }) {
  const [value, setValue] = useState(() => localStorage.getItem(key) || 'plain');
  const [error, setError] = useState('');
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  function choose(next: string) {
    try {
      if (next === 'plain') localStorage.removeItem(key);
      else localStorage.setItem(key, next);
      setValue(next);
      dialog.current?.close();
    } catch { setError('Không đủ dung lượng lưu ảnh. Hãy thử ảnh nhỏ hơn.'); }
  }

  return (
    <div className="relative bg-white border border-[#E7E1D7] rounded-2xl p-3 sm:p-4 md:p-5 shadow-xs" style={background(value)}>
      <div className="space-y-3.5">{children}</div>
      <button type="button" aria-label="Đổi nền kế hoạch" title="Đổi nền kế hoạch"
        className="absolute top-8 sm:top-9 md:top-10 right-3 md:right-5 cursor-pointer p-2 rounded-lg text-[#625c51] bg-white/90 hover:bg-[#eeeae2]"
        onClick={() => { setError(''); dialog.current?.showModal(); }}>
        <Palette size={16} />
      </button>
      <dialog ref={dialog} aria-label="Nền kế hoạch" className="m-auto p-5 rounded-2xl w-[min(92vw,420px)] bg-white text-[#2c2825] backdrop:bg-stone-950/30 shadow-xl">
        <div className="flex justify-between items-center mb-4">
          <h3 className="font-bold">Nền kế hoạch</h3>
          <button type="button" aria-label="Đóng" className="p-2 cursor-pointer" onClick={() => dialog.current?.close()}><X size={18} /></button>
        </div>
        <div className="grid grid-cols-2 gap-3 text-sm">
          {options.map(option => (
            <button key={option.id} type="button" aria-pressed={value === option.id} onClick={() => choose(option.id)}
              className="rounded-xl border border-[#e7e1d7] overflow-hidden cursor-pointer aria-pressed:ring-2 aria-pressed:ring-[#49774a] hover:border-[#49774a]">
              <span className="block h-14 border-b border-[#eeeae2]" style={background(option.id)} />
              <span className="block py-2">{option.title}</span>
            </button>
          ))}
        </div>
        <input ref={picker} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={async e => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (!file) return;
          try { choose(await photo(file)); }
          catch { setError('Không đọc được ảnh. Chọn JPG, PNG hoặc WebP tối đa 12 MB.'); }
        }} />
        <button type="button" onClick={() => picker.current?.click()} className="w-full mt-4 flex justify-center items-center gap-2 py-2.5 text-sm bg-[#eff5ed] text-[#295630] rounded-xl cursor-pointer">
          <ImagePlus size={17} /> Chọn ảnh từ máy
        </button>
        <p className="mt-2 text-xs text-[#655e56]">Nền chỉ áp dụng cho khung này và được lưu trên trình duyệt.</p>
        {error && <p role="alert" className="text-red-700 text-sm mt-2">{error}</p>}
      </dialog>
    </div>
  );
}
