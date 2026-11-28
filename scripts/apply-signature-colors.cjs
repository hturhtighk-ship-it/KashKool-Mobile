/* One-off maintenance script: publish the v73 identity colours into the
   store table (preview swatches + descriptions) in 01-app-core.js. */
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'assets', 'js', '01-app-core.js');

/* id -> { preview: [paper, sheet, grid, signature, ink], descAr, descEn } */
const T = {
  classic: {
    preview: ['#F1ECDF', '#F9F4E8', '#DCD3BE', '#A8791F', '#262C38'],
    descAr: 'الهوية الأساسية: ورق منظم بلون عاجي دافئ، حبر أزرق داكن، ومشبك نحاسي ذهبي هو لون التمييز — هدوء وتركيز بلا زحمة.',
    descEn: 'The core identity: warm ivory paper, deep blue-black ink, and a brass-gold clasp as its signature colour — calm focus without noise.',
  },
  school: {
    preview: ['#EBE3D0', '#F9F5E9', '#D8CFB4', '#B2472E', '#2A333C'],
    descAr: 'دفتر مدرسى كامل: ورق كريمي، خط هامش أحمر، وعلامة زرقاء — لون التمييز هو أحمر الحبر المدرسي.',
    descEn: 'A full school-desk identity: cream paper, a red margin rule, and a blue pen — the signature is schoolhouse red ink.',
  },
  football: {
    preview: ['#0B2719', '#F3F8F1', '#1D4A30', '#4FAE6A', '#16221A'],
    descAr: 'ملعب كامل في الواجهة: خطوط الملعب، لوحة مباراة، وطاقة تنافسية — لون التمييز هو الأخضر المضيء للعشب تحت الأضواء.',
    descEn: 'A full match-day identity: pitch lines, scoreboard cues, and competitive energy — the signature is floodlit turf green.',
  },
  galaxy: {
    preview: ['#070918', '#111631', '#242A5A', '#8B7CFF', '#EFEDFA'],
    descAr: 'مساحة عميقة ببطاقات زجاجية ونجوم متحركة — لون التمييز هو بنفسج السديم المتوهج.',
    descEn: 'Deep-space glass, moving stars, and luminous focus surfaces — the signature is glowing nebula violet.',
  },
  cyber: {
    preview: ['#061415', '#0C171A', '#12343A', '#31F2C2', '#DEF7F1'],
    descAr: 'واجهة HUD مستقبلية: شبكة، حواف مضيئة، وتفاصيل رقمية حادة — لون التمييز هو أخضر الطرفية النعناعي.',
    descEn: 'A futuristic HUD: scanlines, neon rails, and sharp digital details — the signature is terminal mint green.',
  },
  nature: {
    preview: ['#DCE8D5', '#F6FBF3', '#C2D2B9', '#5B8A51', '#22362A'],
    descAr: 'مساحة نباتية ناعمة: أشكال عضوية، فراغات أوسع وألوان مريحة — لون التمييز هو أخضر الورقة.',
    descEn: 'An organic workspace: soft shapes, generous spacing, and restorative colours — the signature is leaf green.',
  },
  academia: {
    preview: ['#2A211C', '#F2E7D5', '#5B4738', '#A7753E', '#E9DCC6'],
    descAr: 'مكتبة كلاسيكية: ورق كريمي، حبر داكن، ظلال ثقيلة ولمسة فاخرة — لون التمييز هو الذهبي القديم على الورق.',
    descEn: 'A classical library: cream paper, dark ink, weighty shadows, and a scholarly mood — the signature is antique gilt on parchment.',
  },
  ocean: {
    preview: ['#071C2B', '#0C2B3A', '#1D6275', '#2E9FB8', '#E2F5FB'],
    descAr: 'عمق أزرق هادئ مع زجاج مائي وتدرجات باردة — لون التمييز هو فيروزي البحيرة، ولون الهامش هو رغوة البحر.',
    descEn: 'Deep blue calm with watery glass surfaces and cool gradients — the signature is lagoon teal, with sea-foam as its margin colour.',
  },
  sunset: {
    preview: ['#341624', '#5A2630', '#8E4B36', '#FFAD5B', '#F8EBDD'],
    descAr: 'ألوان غروب دافئة مع بطاقات زجاجية وتوهج برتقالي — لون التمييز هو كهرماني الساعة الذهبية.',
    descEn: 'Warm sunset gradients, soft glass cards, and amber glow — the signature is golden-hour amber.',
  },
  mono: {
    preview: ['#EAE9E5', '#F6F5F1', '#B8B7B2', '#232326', '#191A1A'],
    descAr: 'واجهة استوديو نظيفة: كربون وحبر فاتح وتباين قوي — لون التمييز هو كربون الغرافيت مع ختم أحمر، لا أسود سافي.',
    descEn: 'A clean studio identity: carbon and chalk with strong contrast — the signature is graphite carbon with a red stamp, never pure black.',
  },
  frost: {
    preview: ['#E9EFEE', '#F5F8F7', '#D0DCDA', '#4A7A93', '#2E4448'],
    descAr: 'أزرق جليدي صافٍ: أسطح باردة، خطوط دقيقة، وتركيز نظيف — لون التمييز هو معدن الجليد الأزرق.',
    descEn: 'Crisp icy blues, cool surfaces, fine lines, and clean focus — the signature is glacier mineral blue.',
  },
  rose: {
    preview: ['#E7D3C2', '#F7EEE7', '#D2B1A4', '#9C5A4C', '#3A1A2D'],
    descAr: 'رمل دافئ ووردي مغبر وعنابي عميق: نعومة أنيقة — لون التمييز هو وردة الصحراء الباهتة.',
    descEn: 'Warm sand, dusty rose, and deep burgundy: soft elegance — the signature is a muted desert rose.',
  },
  golden: {
    preview: ['#2B241F', '#3A312B', '#5A4D43', '#F4A900', '#F6EDDB'],
    descAr: 'بني شوكولاتة دافئ مع توهج خردلي — لون التمييز هو الخردلي الذهبي، ولون الهامش هو ورد الغروب الدافئ.',
    descEn: 'Chocolate brown with a mustard glow — the signature is golden-hour mustard, with a warm rose margin.',
  },
  metro: {
    preview: ['#E7EDF4', '#FAFCFE', '#D5DFE9', '#1677D2', '#18283D'],
    descAr: 'واجهة مستوحاة من خرائط المترو: محطات مترابطة وخطوط واضحة — لون التمييز هو أزرق الخط الرسمي.',
    descEn: 'A transit-map workspace with connected stations and route lines — the signature is official transit blue.',
  },
  blueprint: {
    preview: ['#081B33', '#102B4B', '#244769', '#55D6FF', '#E4F1FA'],
    descAr: 'مخطط هندسي داكن بشبكة دقيقة وعلامات قياس — لون التمييز هو سماوي المخطط الهندسي، ولون الهامش كهرماني التعليقات.',
    descEn: 'A calm technical blueprint with a precise grid and measurement marks — the signature is blueprint cyan, with amber annotations.',
  },
  swiss: {
    preview: ['#F1F0EC', '#FBFBF9', '#E4E2DC', '#E53935', '#1A1A1E'],
    descAr: 'هوية تحريرية جريئة: مساحات بيضاء، عناوين كبيرة، شبكة غير متماثلة — لون التمييز هو الأحمر الإشاري، لا أبيض سافي.',
    descEn: 'A bold editorial identity with generous whitespace and an asymmetric grid — the signature is signal red, never pure white.',
  },
  fire: {
    preview: ['#1B100D', '#281914', '#39221A', '#EF7138', '#F6E7D7'],
    descAr: 'ثيم سري يظهر بعد العثور على الجمرة: هوية داكنة دافئة بلمسات نحاسية — لون التمييز هو نحاس الجمر المتوهج.',
    descEn: 'A secret theme revealed by finding the ember: a warm charcoal identity with copper accents — the signature is glowing ember copper.',
  },
  anime: {
    preview: ['#080E1A', '#1B2437', '#2B3850', '#FF5576', '#F0F1F7'],
    descAr: 'هوية أنمي مرسومة بالحبر: لوحات مانجا، سماء ليلية، خطوط سرعة — لون التمييز هو قرمزي زهرة الكرز.',
    descEn: 'A hand-inked anime identity with manga panels, night skies, and speed lines — the signature is sakura crimson.',
  },
  manga: {
    preview: ['#D7D4CE', '#E9E6DF', '#C2BEB6', '#9A4033', '#2B2A30'],
    descAr: 'هوية مانجا كاملة بورق رمادي دافئ وسحب تفكير: لون التمييز هو ختم الفيرميليون، ولون الهامش هو حبر السومي الأسود.',
    descEn: 'A complete manga identity with warm grey paper and thought clouds — the signature is a vermillion seal, with black sumi ink as margin.',
  },
};

let src = fs.readFileSync(FILE, 'utf8');
const start = src.indexOf('var STORE_THEMES = [');
if (start < 0) throw new Error('STORE_THEMES not found');
const end = src.indexOf('\n  ];', start);
if (end < 0) throw new Error('STORE_THEMES end not found');

const block = src.slice(start, end);
const idRe = /id:\s*'([a-z]+)',/g;
const hits = [];
let m;
while ((m = idRe.exec(block)) !== null) hits.push({ id: m[1], at: m.index, len: m[0].length });

const seen = new Set();
let out = '';
let cursor = 0;
for (const h of hits) {
  if (!T[h.id]) continue;
  const chunkEnd = hits.find((x) => x.at > h.at) ? hits.find((x) => x.at > h.at).at : block.length;
  let chunk = block.slice(h.at, chunkEnd);
  const t = T[h.id];
  const before = chunk;
  chunk = chunk.replace(
    /preview:\s*\[[^\]]*\]/,
    "preview: ['" + t.preview.join("', '") + "']"
  );
  chunk = chunk.replace(/descAr:\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/s, "descAr: '" + t.descAr + "'");
  chunk = chunk.replace(/descEn:\s*('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/s, "descEn: '" + t.descEn + "'");
  if (chunk === before) throw new Error('no change for theme ' + h.id);
  out += block.slice(cursor, h.at) + chunk;
  cursor = chunkEnd;
  seen.add(h.id);
}
out += block.slice(cursor);

const missing = Object.keys(T).filter((k) => !seen.has(k));
if (missing.length) throw new Error('themes not patched: ' + missing.join(', '));

src = src.slice(0, start) + out + src.slice(end);
fs.writeFileSync(FILE, src, 'utf8');
console.log('patched themes: ' + seen.size);
