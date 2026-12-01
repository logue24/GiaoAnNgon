/* =========================================================
   Giao Ăn Ngon — script.js
   File này vừa là mã chạy trang web, vừa là Service Worker
   (giúp trang mở được và dùng được khi KHÔNG có mạng).
   ========================================================= */
'use strict';

/* ⬇️ DÁN ĐƯỜNG LINK APPS SCRIPT (URL ứng dụng web, đuôi /exec) VÀO GIỮA HAI DẤU NGOẶC KÉP ⬇️ */
const SCRIPT_URL = "aHR0cHM6Ly9zY3JpcHQuZ29vZ2xlLmNvbS9tYWNyb3Mvcy9BS2Z5Y2J3RDhmNDE5RVdnb2FjRmJlbnF1QmtIZmF1dzBDbURjOV94a2lWU0wycjF5V0FYR0ZkNFBjQ0M2VDRHSWxYcHpTTHYvZXhlYw==";
/* (Có thể dán link thường, hoặc link đã mã hoá Base64 nếu không muốn lộ link.) */

const BRAND = 'Giao Ăn Ngon';
const APP_CACHE = '1277foods-cache-v9';

if (typeof window === 'undefined') {
  /* ================= SERVICE WORKER (chạy nền, offline) ================= */
  const CORE = ['./', './index.html', './style.css', './script.js', './manifest.webmanifest', './icon-192.png', './icon-512.png', './icon-maskable-512.png'];
  const CDN_HOSTS = ['i.ibb.co', 'fonts.googleapis.com', 'fonts.gstatic.com'];

  self.addEventListener('install', (e) => {
    e.waitUntil(
      caches.open(APP_CACHE)
        .then((c) => Promise.all(CORE.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(() => null))))
        .then(() => self.skipWaiting())
    );
  });

  self.addEventListener('activate', (e) => {
    e.waitUntil(
      caches.keys()
        .then((keys) => Promise.all(keys.filter((k) => k.startsWith('1277foods-cache') && k !== APP_CACHE).map((k) => caches.delete(k))))
        .then(() => self.clients.claim())
    );
  });

  self.addEventListener('message', (e) => {
    const d = e.data || {};
    if (d.type === 'precache' && Array.isArray(d.urls)) {
      e.waitUntil(caches.open(APP_CACHE).then((c) => Promise.all(d.urls.map(async (u) => {
        try {
          if (await c.match(u)) return;
          const res = await fetch(u, { mode: 'no-cors' });
          if (res && (res.ok || res.type === 'opaque')) await c.put(u, res);
        } catch (err) { /* bỏ qua */ }
      }))));
    }
  });

  self.addEventListener('fetch', (e) => {
    const req = e.request;
    if (req.method !== 'GET') return;
    let url;
    try { url = new URL(req.url); } catch (err) { return; }

    /* Lượt truy cập: luôn lấy từ mạng, không lưu cache */
    if (/script\.google(usercontent)?\.com$/.test(url.hostname)) return;

    if (url.origin === self.location.origin) {
      /* File của trang: ưu tiên mạng (để luôn mới), mất mạng thì lấy bản đã lưu */
      e.respondWith(
        fetch(req).then((res) => {
          if (res && res.ok) {
            const copy = res.clone();
            caches.open(APP_CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        }).catch(() =>
          caches.match(req, { ignoreSearch: true }).then((r) => r ||
            (req.mode === 'navigate' ? caches.match('./index.html').then((x) => x || caches.match('./')) : Response.error()))
        )
      );
      return;
    }

    /* Ảnh tải kiểu CORS (để tạo ảnh chia sẻ) thì lấy thẳng từ mạng */
    if (url.hostname === 'i.ibb.co' && req.mode === 'cors') return;

    if (CDN_HOSTS.includes(url.hostname)) {
      /* Ảnh món ăn và phông chữ: ưu tiên bản đã lưu (chạy offline) */
      e.respondWith(
        caches.match(req).then((hit) => hit || fetch(req).then((res) => {
          if (res && (res.ok || res.type === 'opaque')) {
            const copy = res.clone();
            caches.open(APP_CACHE).then((c) => c.put(req, copy)).catch(() => {});
          }
          return res;
        }))
      );
    }
  });

  /* ---------- Dữ liệu đơn hàng dùng chung giữa trang và Service Worker ---------- */
  const DATA_CACHE = '1277foods-data';
  const dataUrl = (name) => new URL(name, self.registration.scope).href;
  const readData = async (name, def) => {
    try { const c = await caches.open(DATA_CACHE); const r = await c.match(dataUrl(name)); return r ? await r.json() : def; } catch (err) { return def; }
  };
  const writeData = async (name, val) => {
    try { const c = await caches.open(DATA_CACHE); await c.put(dataUrl(name), new Response(JSON.stringify(val), { headers: { 'Content-Type': 'application/json' } })); } catch (err) { /* bỏ qua */ }
  };
  /* Đường link đẹp của trang (KHÔNG BAO GIỜ mở script.js) */
  const appUrl = (hash) => self.registration.scope + (hash || '');
  const DEF_TITLE = BRAND + ' – Giao hàng thành công ✅';
  /* Nội dung đã được trang soạn sẵn theo ngôn ngữ bạn chọn (đơn cũ: tiếng Việt) */
  const orderNotif = (o, silent) => ({
    body: o.body || `Đơn #${o.code}: ${o.name || 'Món ăn'}${o.more > 0 ? ` và ${o.more} món khác` : ''} đã giao thành công tới Nhà mình. Chúc bạn ngon miệng! 😋`,
    icon: o.img || undefined,
    image: o.img || undefined,
    tag: 'order-' + o.code,
    renotify: !silent,
    silent: !!silent,
    vibrate: silent ? undefined : [120, 60, 120],
    timestamp: o.at,
    data: { url: appUrl('#/order/' + o.code) }
  });

  /* ---------- Thông báo đẩy: hiện cả khi đã thoát trình duyệt ---------- */
  self.addEventListener('push', (e) => {
    e.waitUntil((async () => {
      const raw = await readData('__orders.json', []);
      const orders = (Array.isArray(raw) ? raw : []).filter((o) => o && o.code && typeof o.at === 'number');
      const done = await readData('__notified.json', []);
      const t = Date.now();
      /* 1) Đơn đã tới giờ giao mà chưa báo */
      let due = orders.filter((o) => !done.includes(o.code) && o.at <= t + 30000).sort((a, b) => a.at - b.at);
      let silent = false;
      if (!due.length) {
        /* 2) Đơn vừa giao đã được báo (trang đang mở tự báo rồi) → chỉ thay thế lặng lẽ, không kêu lần 2 */
        const last = orders.filter((o) => o.at <= t + 30000 && t - o.at < 900000).sort((a, b) => b.at - a.at)[0];
        if (last) { due = [last]; silent = true; }
      }
      /* 3) Lệch đồng hồ thiết bị: lấy đơn sắp giao sớm nhất */
      if (!due.length) due = orders.filter((o) => !done.includes(o.code)).sort((a, b) => a.at - b.at).slice(0, 1);
      if (!due.length) {
        const g = await readData('__generic.json', null) || {};
        await self.registration.showNotification(g.title || DEF_TITLE, {
          body: g.body || 'Đơn hàng của bạn đã giao thành công tới Nhà mình. Chúc bạn ngon miệng! 😋',
          tag: '1277foods-order', data: { url: appUrl('#/orders') }
        });
        return;
      }
      for (const o of due) {
        await self.registration.showNotification(o.title || DEF_TITLE, orderNotif(o, silent));
        if (!done.includes(o.code)) done.push(o.code);
      }
      await writeData('__notified.json', done.slice(-200));
    })());
  });

  /* ---------- Chạm vào thông báo → mở đúng trang đơn hàng ---------- */
  self.addEventListener('notificationclick', (e) => {
    e.notification.close();
    const scope = self.registration.scope;
    let target = (e.notification.data && e.notification.data.url) || '';
    try { target = new URL(target.startsWith('#') ? scope + target : target, scope).href; } catch (err) { target = scope; }
    if (!target.startsWith(scope) || /\/(script\.js|style\.css)/.test(target)) target = scope;
    e.waitUntil((async () => {
      const list = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const c of list) {
        if (!c.url.startsWith(scope)) continue;
        try {
          if (c.navigate) { const nc = await c.navigate(target); if (nc && nc.focus) await nc.focus(); else if (c.focus) await c.focus(); return; }
        } catch (err) { /* thử mở cửa sổ mới */ }
      }
      if (self.clients.openWindow) await self.clients.openWindow(target);
    })());
  });
} else {
(function () {
/* ================= ỨNG DỤNG ================= */

/* ---------- Dữ liệu trò chơi: Shipper emoji, quốc kỳ, danh hiệu ---------- */
/* Danh sách emoji Shipper (giữ nguyên thứ tự gốc; trùng lặp được lọc tự động bên dưới) */
const SHIPPER_SRC = ['🍓','🍒','🍎','🍅','🌶️','🍉','🍑','🍊','🥕','🥭','🍍','🍌','🌽','🍋','🍋‍🟩','🍈','🍐','🫛','🥬','🫑','🍏','🥝','🥑','🫒','🥦','🥒','🫐','🍇','🍆','🍠','🫜','🥥','🥔','🍄‍🟫','🧅','🫚','🧄','🫘','🌰','🥜','🍞','🫓','🥐','🥖','🥯','🧇','🥞','🍳','🥚','🧀','🥓','🥩','🍗','🍖','🍔','🌭','🥪','🥨','🍟','🍕','🫔','🌮','🌯','🥙','🧆','🥘','🍝','🥫','🫕','🥣','🥗','🍲','🍛','🍜','🦪','🦞','🍣','🍤','🥡','🍚','🍱','🥟','🍢','🍙','🍘','🍥','🍡','🥠','🥮','🍧','🍨','🍦','🥧','🍰','🍮','🎂','🧁','🍭','🍬','🍫','🍩','🍪','🍯','🧂','🧈','🍿','🧊','🫙','🥤','🧋','🧃','🥛','🍼','🍵','☕','🫖','🧉','🍺','🍻','🥂','🍾','🍷','🥃','🫗','🍸','🍹','🍶','🥢','🍴','🥄','🔪','🍽️','🐵','🦁','🐯','🐱','🐶','🐺','🐻','🐻‍❄️','🐨','🐼','🐹','🐭','🐰','🦊','🐮','🐷','🐽','🐗','🦄','🐴','🫎','🐲','🦎','🐉','🦖','🦕','🐢','🐊','🐍','🐸','🐇','🐁','🐀','🐈','🐈‍⬛','🐩','🐕','🦮','🐕‍🦺','🐖','🐎','🫏','🐄','🐂','🐃','🦬','🐏','🐑','🐐','🦌','🦙','🦥','🦘','🦓','🐘','🦣','🦏','🦛','🦒','🐆','🐅','🐒','🦍','🦧','🐪','🐫','🐿️','🦫','🦝','🦨','🦡','🦔','🦦','🦇','🪽','🪶','🐦','🐦‍⬛','🐓','🐔','🐣','🐤','🐥','🦅','🦉','🦜','🕊️','🦤','🦢','🦆','🪿','🦩','🦚','🐦‍🔥','🦃','🐧','🦭','🦈','🫍','🐬','🐋','🐳','🐟','🐠','🐡','🦐','🦞','🦀','🦑','🐙','🪼','🦪','🪸','🫧','🦂','🕷️','🕸️','🐚','🐌','🐜','🦗','🪲','🦟','🪳','🪰','🐝','🐞','🦋','🐛','🪱','🦠','🐾'];

/* Nhóm Shipper: [khóa, emoji biểu tượng, tên tiếng Việt (khóa dịch)] */
const SHP_GROUPS = [
  ['fr', '🍓', 'Trái cây'], ['ve', '🥕', 'Rau củ'], ['fo', '🍔', 'Đồ ăn'], ['de', '🍰', 'Bánh ngọt'],
  ['dr', '🧋', 'Đồ uống'], ['an', '🐮', 'Động vật'], ['pe', '🐶', 'Thú cưng'], ['wi', '🦁', 'Động vật hoang dã'],
  ['bi', '🐦', 'Chim'], ['se', '🐬', 'Sinh vật biển'], ['in', '🐝', 'Côn trùng'], ['ot', '✨', 'Các emoji khác']
];

/* emoji|nhóm|Tiếng Việt|English|日本語|한국어|中文|ภาษาไทย */
const SHP_INFO_TXT = `
🍓|fr|Dâu tây|Strawberry|イチゴ|딸기|草莓|สตรอว์เบอร์รี
🍒|fr|Anh đào|Cherries|さくらんぼ|체리|樱桃|เชอร์รี
🍎|fr|Táo đỏ|Red Apple|赤いりんご|빨간 사과|红苹果|แอปเปิลแดง
🍉|fr|Dưa hấu|Watermelon|スイカ|수박|西瓜|แตงโม
🍑|fr|Đào|Peach|桃|복숭아|桃子|ลูกพีช
🍊|fr|Quýt|Tangerine|みかん|귤|橘子|ส้ม
🥭|fr|Xoài|Mango|マンゴー|망고|芒果|มะม่วง
🍍|fr|Dứa|Pineapple|パイナップル|파인애플|菠萝|สับปะรด
🍌|fr|Chuối|Banana|バナナ|바나나|香蕉|กล้วย
🍋|fr|Chanh vàng|Lemon|レモン|레몬|柠檬|เลมอน
🍋‍🟩|fr|Chanh xanh|Lime|ライム|라임|青柠|มะนาว
🍈|fr|Dưa lưới|Melon|メロン|멜론|甜瓜|เมลอน
🍐|fr|Lê|Pear|洋なし|배|梨|ลูกแพร์
🍏|fr|Táo xanh|Green Apple|青りんご|풋사과|青苹果|แอปเปิลเขียว
🥝|fr|Kiwi|Kiwi|キウイ|키위|猕猴桃|กีวี
🫐|fr|Việt quất|Blueberries|ブルーベリー|블루베리|蓝莓|บลูเบอร์รี
🍇|fr|Nho|Grapes|ぶどう|포도|葡萄|องุ่น
🥥|fr|Dừa|Coconut|ココナッツ|코코넛|椰子|มะพร้าว
🥑|fr|Bơ|Avocado|アボカド|아보카도|牛油果|อะโวคาโด
🫒|fr|Ô liu|Olive|オリーブ|올리브|橄榄|มะกอก
🍅|ve|Cà chua|Tomato|トマト|토마토|番茄|มะเขือเทศ
🌶️|ve|Ớt|Hot Pepper|唐辛子|고추|辣椒|พริก
🥕|ve|Cà rốt|Carrot|にんじん|당근|胡萝卜|แครอท
🌽|ve|Bắp|Corn|とうもろこし|옥수수|玉米|ข้าวโพด
🫛|ve|Đậu Hà Lan|Pea Pod|えんどう豆|완두콩|豌豆荚|ถั่วลันเตา
🥬|ve|Cải xanh|Leafy Green|青菜|잎채소|青菜|ผักใบเขียว
🫑|ve|Ớt chuông|Bell Pepper|ピーマン|피망|甜椒|พริกหยวก
🥦|ve|Bông cải xanh|Broccoli|ブロッコリー|브로콜리|西兰花|บรอกโคลี
🥒|ve|Dưa chuột|Cucumber|きゅうり|오이|黄瓜|แตงกวา
🍆|ve|Cà tím|Eggplant|なす|가지|茄子|มะเขือม่วง
🍠|ve|Khoai lang|Sweet Potato|焼き芋|고구마|红薯|มันเทศ
🫜|ve|Củ cải|Root Vegetable|根菜|뿌리채소|根茎蔬菜|ผักหัว
🥔|ve|Khoai tây|Potato|じゃがいも|감자|土豆|มันฝรั่ง
🍄‍🟫|ve|Nấm nâu|Brown Mushroom|ブラウンマッシュルーム|갈색 버섯|褐蘑菇|เห็ดสีน้ำตาล
🧅|ve|Củ hành|Onion|玉ねぎ|양파|洋葱|หอมใหญ่
🫚|ve|Gừng|Ginger|しょうが|생강|生姜|ขิง
🧄|ve|Củ tỏi|Garlic|にんにく|마늘|大蒜|กระเทียม
🫘|ve|Hạt đậu|Beans|豆|콩|豆子|ถั่ว
🌰|ve|Hạt dẻ|Chestnut|栗|밤|栗子|เกาลัด
🥜|ve|Lạc|Peanuts|ピーナッツ|땅콩|花生|ถั่วลิสง
🍞|fo|Bánh mì gối|Bread|食パン|식빵|面包|ขนมปัง
🫓|fo|Bánh mì dẹt|Flatbread|フラットブレッド|납작빵|扁面包|แฟลตเบรด
🥐|fo|Bánh sừng bò|Croissant|クロワッサン|크루아상|可颂|ครัวซองต์
🥖|fo|Bánh mì Pháp|Baguette|バゲット|바게트|法棍|บาแก็ต
🥯|fo|Bánh vòng|Bagel|ベーグル|베이글|贝果|เบเกิล
🧇|fo|Bánh tổ ong|Waffle|ワッフル|와플|华夫饼|วาฟเฟิล
🥞|fo|Bánh kếp|Pancakes|パンケーキ|팬케이크|松饼|แพนเค้ก
🍳|fo|Trứng ốp la|Fried Egg|目玉焼き|달걀프라이|煎蛋|ไข่ดาว
🥚|fo|Quả trứng|Egg|卵|달걀|鸡蛋|ไข่
🧀|fo|Phô mai|Cheese|チーズ|치즈|奶酪|ชีส
🥓|fo|Thịt xông khói|Bacon|ベーコン|베이컨|培根|เบคอน
🥩|fo|Bít tết|Steak|ステーキ|스테이크|牛排|สเต๊ก
🍗|fo|Đùi gà|Chicken Leg|チキンレッグ|닭다리|鸡腿|น่องไก่
🍖|fo|Thịt có xương|Meat on Bone|骨付き肉|뼈 고기|带骨肉|เนื้อติดกระดูก
🍔|fo|Hamburger|Hamburger|ハンバーガー|햄버거|汉堡|แฮมเบอร์เกอร์
🌭|fo|Bánh mì xúc xích|Hot Dog|ホットドッグ|핫도그|热狗|ฮอทดอก
🥪|fo|Bánh sandwich|Sandwich|サンドイッチ|샌드위치|三明治|แซนด์วิช
🥨|fo|Bánh xoắn|Pretzel|プレッツェル|프레첼|椒盐卷饼|เพรตเซล
🍟|fo|Khoai tây chiên|French Fries|フライドポテト|감자튀김|薯条|เฟรนช์ฟรายส์
🍕|fo|Pizza|Pizza|ピザ|피자|披萨|พิซซ่า
🫔|fo|Tamale|Tamale|タマル|타말레|玉米粽|ทามาเล
🌮|fo|Taco|Taco|タコス|타코|塔可|ทาโก้
🌯|fo|Burrito|Burrito|ブリトー|부리토|墨西哥卷饼|เบอร์ริโต
🥙|fo|Bánh mì pita|Stuffed Flatbread|ケバブサンド|케밥|皮塔饼|เคบับ
🧆|fo|Falafel|Falafel|ファラフェル|팔라펠|法拉费|ฟาลาเฟล
🥘|fo|Chảo paella|Paella|パエリア|파에야|西班牙海鲜饭|ปาเอยา
🍝|fo|Mì Ý|Spaghetti|スパゲッティ|스파게티|意大利面|สปาเกตตี
🥫|fo|Đồ hộp|Canned Food|缶詰|통조림|罐头|อาหารกระป๋อง
🫕|fo|Lẩu phô mai|Fondue|フォンデュ|퐁뒤|芝士火锅|ฟองดู
🥣|fo|Bát ngũ cốc|Cereal Bowl|シリアル|시리얼|麦片粥|ซีเรียล
🥗|fo|Rau trộn|Green Salad|サラダ|샐러드|沙拉|สลัด
🍲|fo|Nồi lẩu|Pot of Food|鍋料理|찌개|火锅|หม้อไฟ
🍛|fo|Cơm cà ri|Curry Rice|カレーライス|카레라이스|咖喱饭|ข้าวแกงกะหรี่
🍜|fo|Tô phở|Noodle Bowl|ラーメン|라면|拉面|ก๋วยเตี๋ยว
🍣|fo|Sushi|Sushi|寿司|초밥|寿司|ซูชิ
🍤|fo|Tôm chiên|Fried Shrimp|エビフライ|새우튀김|炸虾|กุ้งทอด
🥡|fo|Hộp mang đi|Takeout Box|テイクアウト|테이크아웃|外卖盒|กล่องอาหาร
🍚|fo|Bát cơm|Cooked Rice|ごはん|밥|米饭|ข้าวสวย
🍱|fo|Cơm hộp|Bento Box|弁当|도시락|便当|ข้าวกล่องเบนโตะ
🥟|fo|Sủi cảo|Dumpling|餃子|만두|饺子|เกี๊ยว
🍢|fo|Xiên oden|Oden|おでん|오뎅|关东煮|โอเด้ง
🍙|fo|Cơm nắm|Rice Ball|おにぎり|주먹밥|饭团|ข้าวปั้น
🍘|fo|Bánh gạo|Rice Cracker|せんべい|쌀과자|米饼|ข้าวเกรียบ
🍥|fo|Chả cá cuộn|Fish Cake|なると|어묵|鱼板|ลูกชิ้นปลา
🍿|fo|Bắp rang|Popcorn|ポップコーン|팝콘|爆米花|ป๊อปคอร์น
🧈|fo|Bơ lạt|Butter|バター|버터|黄油|เนย
🍡|de|Bánh dango|Dango|団子|경단|日式团子|ดังโงะ
🥠|de|Bánh may mắn|Fortune Cookie|フォーチュンクッキー|포춘쿠키|幸运饼干|ฟอร์จูนคุกกี้
🥮|de|Bánh trung thu|Moon Cake|月餅|월병|月饼|ขนมไหว้พระจันทร์
🍧|de|Đá bào|Shaved Ice|かき氷|빙수|刨冰|น้ำแข็งไส
🍨|de|Kem ly|Ice Cream|アイスクリーム|아이스크림|冰淇淋|ไอศกรีม
🍦|de|Kem ốc quế|Soft Ice Cream|ソフトクリーム|소프트아이스크림|甜筒|ซอฟต์ครีม
🥧|de|Bánh pie|Pie|パイ|파이|派|พาย
🍰|de|Bánh kem miếng|Shortcake|ショートケーキ|조각 케이크|蛋糕|เค้ก
🍮|de|Bánh flan|Custard|プリン|푸딩|布丁|คัสตาร์ด
🎂|de|Bánh sinh nhật|Birthday Cake|バースデーケーキ|생일 케이크|生日蛋糕|เค้กวันเกิด
🧁|de|Bánh cupcake|Cupcake|カップケーキ|컵케이크|纸杯蛋糕|คัพเค้ก
🍭|de|Kẹo mút|Lollipop|ペロペロキャンディ|막대사탕|棒棒糖|อมยิ้ม
🍬|de|Viên kẹo|Candy|キャンディ|사탕|糖果|ลูกอม
🍫|de|Sô-cô-la|Chocolate Bar|チョコレート|초콜릿|巧克力|ช็อกโกแลต
🍩|de|Bánh donut|Doughnut|ドーナツ|도넛|甜甜圈|โดนัท
🍪|de|Bánh quy|Cookie|クッキー|쿠키|曲奇|คุกกี้
🍯|de|Hũ mật ong|Honey Pot|はちみつ|꿀|蜂蜜|น้ำผึ้ง
🧊|dr|Đá viên|Ice|氷|얼음|冰块|น้ำแข็ง
🥤|dr|Ly nước ngọt|Cup with Straw|ソフトドリンク|음료수|饮料|น้ำอัดลม
🧋|dr|Trà sữa trân châu|Bubble Tea|タピオカティー|버블티|珍珠奶茶|ชานมไข่มุก
🧃|dr|Hộp nước ép|Juice Box|ジュースパック|주스 팩|果汁盒|น้ำผลไม้กล่อง
🥛|dr|Ly sữa|Glass of Milk|牛乳|우유|牛奶|นม
🍼|dr|Bình sữa|Baby Bottle|哺乳瓶|젖병|奶瓶|ขวดนม
🍵|dr|Trà xanh|Green Tea|お茶|녹차|绿茶|ชาเขียว
☕|dr|Cà phê|Coffee|コーヒー|커피|咖啡|กาแฟ
🫖|dr|Ấm trà|Teapot|ティーポット|찻주전자|茶壶|กาน้ำชา
🧉|dr|Trà mate|Mate|マテ茶|마테차|马黛茶|ชามาเต
🍺|dr|Cốc bia|Beer Mug|ビール|맥주|啤酒|เบียร์
🍻|dr|Cụng ly bia|Clinking Beer Mugs|乾杯ビール|건배 맥주|干杯啤酒|ชนแก้วเบียร์
🥂|dr|Cụng ly|Clinking Glasses|乾杯グラス|건배 잔|干杯|ชนแก้ว
🍾|dr|Sâm panh|Champagne|シャンパン|샴페인|香槟|แชมเปญ
🍷|dr|Rượu vang|Wine Glass|ワイン|와인|葡萄酒|ไวน์
🥃|dr|Ly rượu mạnh|Tumbler Glass|ウイスキー|위스키|威士忌|วิสกี้
🫗|dr|Rót nước|Pouring Liquid|注ぐ|따르기|倒饮料|รินน้ำ
🍸|dr|Cocktail|Cocktail|カクテル|칵테일|鸡尾酒|ค็อกเทล
🍹|dr|Nước nhiệt đới|Tropical Drink|トロピカルドリンク|트로피컬 음료|热带饮料|เครื่องดื่มทรอปิคอล
🍶|dr|Rượu sake|Sake|日本酒|사케|清酒|สาเก
🐮|an|Mặt bò|Cow Face|牛の顔|소 얼굴|牛头|หน้าวัว
🐷|an|Mặt heo|Pig Face|豚の顔|돼지 얼굴|猪头|หน้าหมู
🐽|an|Mũi heo|Pig Nose|豚の鼻|돼지 코|猪鼻子|จมูกหมู
🐴|an|Mặt ngựa|Horse Face|馬の顔|말 얼굴|马头|หน้าม้า
🐖|an|Heo|Pig|豚|돼지|猪|หมู
🐎|an|Ngựa|Horse|馬|말|马|ม้า
🫏|an|Lừa|Donkey|ロバ|당나귀|驴|ลา
🐄|an|Bò sữa|Cow|乳牛|젖소|奶牛|วัว
🐂|an|Bò đực|Ox|雄牛|황소|公牛|วัวตัวผู้
🐃|an|Trâu|Water Buffalo|水牛|물소|水牛|ควาย
🐏|an|Cừu đực|Ram|雄羊|숫양|公羊|แกะตัวผู้
🐑|an|Cừu|Ewe|羊|양|绵羊|แกะ
🐐|an|Dê|Goat|ヤギ|염소|山羊|แพะ
🐪|an|Lạc đà một bướu|Camel|ラクダ|낙타|骆驼|อูฐ
🐫|an|Lạc đà hai bướu|Two-Hump Camel|フタコブラクダ|쌍봉낙타|双峰驼|อูฐสองโหนก
🦙|an|Lạc đà không bướu|Llama|ラマ|라마|羊驼|ลามะ
🐀|an|Chuột cống|Rat|ドブネズミ|쥐|老鼠|หนูท่อ
🐱|pe|Mặt mèo|Cat Face|猫の顔|고양이 얼굴|猫脸|หน้าแมว
🐶|pe|Mặt chó|Dog Face|犬の顔|강아지 얼굴|狗脸|หน้าหมา
🐹|pe|Chuột hamster|Hamster|ハムスター|햄스터|仓鼠|แฮมสเตอร์
🐭|pe|Mặt chuột|Mouse Face|ネズミの顔|생쥐 얼굴|鼠脸|หน้าหนู
🐰|pe|Mặt thỏ|Rabbit Face|ウサギの顔|토끼 얼굴|兔脸|หน้ากระต่าย
🐇|pe|Thỏ|Rabbit|ウサギ|토끼|兔子|กระต่าย
🐁|pe|Chuột nhắt|Mouse|ハツカネズミ|생쥐|小鼠|หนู
🐈|pe|Mèo|Cat|猫|고양이|猫|แมว
🐈‍⬛|pe|Mèo đen|Black Cat|黒猫|검은 고양이|黑猫|แมวดำ
🐩|pe|Chó poodle|Poodle|プードル|푸들|贵宾犬|พุดเดิ้ล
🐕|pe|Chó|Dog|犬|개|狗|หมา
🦮|pe|Chó dẫn đường|Guide Dog|盲導犬|안내견|导盲犬|สุนัขนำทาง
🐕‍🦺|pe|Chó nghiệp vụ|Service Dog|介助犬|도우미견|服务犬|สุนัขช่วยเหลือ
🐢|pe|Rùa|Turtle|カメ|거북이|乌龟|เต่า
🐵|wi|Mặt khỉ|Monkey Face|サルの顔|원숭이 얼굴|猴脸|หน้าลิง
🦁|wi|Sư tử|Lion|ライオン|사자|狮子|สิงโต
🐯|wi|Mặt hổ|Tiger Face|トラの顔|호랑이 얼굴|虎脸|หน้าเสือ
🐺|wi|Sói|Wolf|オオカミ|늑대|狼|หมาป่า
🐻|wi|Gấu|Bear|クマ|곰|熊|หมี
🐻‍❄️|wi|Gấu Bắc Cực|Polar Bear|シロクマ|북극곰|北极熊|หมีขั้วโลก
🐨|wi|Gấu túi|Koala|コアラ|코알라|考拉|โคอาลา
🐼|wi|Gấu trúc|Panda|パンダ|판다|熊猫|แพนด้า
🦊|wi|Cáo|Fox|キツネ|여우|狐狸|จิ้งจอก
🐗|wi|Heo rừng|Boar|イノシシ|멧돼지|野猪|หมูป่า
🫎|wi|Nai sừng tấm|Moose|ヘラジカ|무스|驼鹿|กวางมูส
🦎|wi|Thằn lằn|Lizard|トカゲ|도마뱀|蜥蜴|กิ้งก่า
🐊|wi|Cá sấu|Crocodile|ワニ|악어|鳄鱼|จระเข้
🐍|wi|Rắn|Snake|ヘビ|뱀|蛇|งู
🐸|wi|Ếch|Frog|カエル|개구리|青蛙|กบ
🦌|wi|Hươu|Deer|シカ|사슴|鹿|กวาง
🦥|wi|Con lười|Sloth|ナマケモノ|나무늘보|树懒|สลอธ
🦘|wi|Chuột túi|Kangaroo|カンガルー|캥거루|袋鼠|จิงโจ้
🦓|wi|Ngựa vằn|Zebra|シマウマ|얼룩말|斑马|ม้าลาย
🐘|wi|Voi|Elephant|ゾウ|코끼리|大象|ช้าง
🦣|wi|Voi ma mút|Mammoth|マンモス|매머드|猛犸象|แมมมอธ
🦏|wi|Tê giác|Rhinoceros|サイ|코뿔소|犀牛|แรด
🦛|wi|Hà mã|Hippopotamus|カバ|하마|河马|ฮิปโป
🦒|wi|Hươu cao cổ|Giraffe|キリン|기린|长颈鹿|ยีราฟ
🐆|wi|Báo|Leopard|ヒョウ|표범|豹|เสือดาว
🐅|wi|Hổ|Tiger|トラ|호랑이|老虎|เสือ
🐒|wi|Khỉ|Monkey|サル|원숭이|猴子|ลิง
🦍|wi|Khỉ đột|Gorilla|ゴリラ|고릴라|大猩猩|กอริลลา
🦧|wi|Đười ươi|Orangutan|オランウータン|오랑우탄|红毛猩猩|อุรังอุตัง
🐿️|wi|Sóc|Chipmunk|リス|다람쥐|花栗鼠|กระรอก
🦫|wi|Hải ly|Beaver|ビーバー|비버|河狸|บีเวอร์
🦝|wi|Gấu mèo|Raccoon|アライグマ|너구리|浣熊|แรคคูน
🦨|wi|Chồn hôi|Skunk|スカンク|스컹크|臭鼬|สกังก์
🦡|wi|Con lửng|Badger|アナグマ|오소리|獾|แบดเจอร์
🦔|wi|Nhím|Hedgehog|ハリネズミ|고슴도치|刺猬|เม่น
🦦|wi|Rái cá|Otter|カワウソ|수달|水獭|นาก
🦇|wi|Dơi|Bat|コウモリ|박쥐|蝙蝠|ค้างคาว
🦬|wi|Bò rừng bison|Bison|バイソン|들소|野牛|ไบซัน
🐦|bi|Chim|Bird|鳥|새|鸟|นก
🐦‍⬛|bi|Chim đen|Black Bird|黒い鳥|검은 새|黑鸟|นกสีดำ
🐓|bi|Gà trống|Rooster|おんどり|수탉|公鸡|ไก่ตัวผู้
🐔|bi|Gà|Chicken|ニワトリ|닭|鸡|ไก่
🐣|bi|Gà con nở|Hatching Chick|ふ化するひよこ|부화하는 병아리|破壳小鸡|ลูกเจี๊ยบฟักไข่
🐤|bi|Gà con|Baby Chick|ひよこ|병아리|小鸡|ลูกเจี๊ยบ
🐥|bi|Gà con nhìn thẳng|Front-Facing Chick|正面のひよこ|정면 병아리|正面小鸡|ลูกเจี๊ยบหน้าตรง
🦅|bi|Đại bàng|Eagle|ワシ|독수리|鹰|นกอินทรี
🦉|bi|Cú mèo|Owl|フクロウ|부엉이|猫头鹰|นกฮูก
🦜|bi|Vẹt|Parrot|オウム|앵무새|鹦鹉|นกแก้ว
🕊️|bi|Bồ câu|Dove|ハト|비둘기|鸽子|นกพิราบ
🦤|bi|Chim dodo|Dodo|ドードー|도도새|渡渡鸟|นกโดโด
🦢|bi|Thiên nga|Swan|白鳥|백조|天鹅|หงส์
🦆|bi|Vịt|Duck|カモ|오리|鸭子|เป็ด
🪿|bi|Ngỗng|Goose|ガチョウ|거위|鹅|ห่าน
🦩|bi|Hồng hạc|Flamingo|フラミンゴ|플라밍고|火烈鸟|นกฟลามิงโก
🦚|bi|Chim công|Peacock|クジャク|공작|孔雀|นกยูง
🦃|bi|Gà tây|Turkey|七面鳥|칠면조|火鸡|ไก่งวง
🐧|bi|Chim cánh cụt|Penguin|ペンギン|펭귄|企鹅|เพนกวิน
🦪|se|Hàu|Oyster|カキ|굴|牡蛎|หอยนางรม
🦞|se|Tôm hùm|Lobster|ロブスター|랍스터|龙虾|กุ้งมังกร
🦭|se|Hải cẩu|Seal|アザラシ|물범|海豹|แมวน้ำ
🦈|se|Cá mập|Shark|サメ|상어|鲨鱼|ฉลาม
🫍|se|Cá voi sát thủ|Orca|シャチ|범고래|虎鲸|วาฬเพชฌฆาต
🐬|se|Cá heo|Dolphin|イルカ|돌고래|海豚|โลมา
🐋|se|Cá voi|Whale|クジラ|고래|鲸鱼|วาฬ
🐳|se|Cá voi phun nước|Spouting Whale|潮を吹くクジラ|물 뿜는 고래|喷水鲸|วาฬพ่นน้ำ
🐟|se|Cá|Fish|魚|물고기|鱼|ปลา
🐠|se|Cá nhiệt đới|Tropical Fish|熱帯魚|열대어|热带鱼|ปลาเขตร้อน
🐡|se|Cá nóc|Blowfish|フグ|복어|河豚|ปลาปักเป้า
🦐|se|Tôm|Shrimp|エビ|새우|虾|กุ้ง
🦀|se|Cua|Crab|カニ|게|螃蟹|ปู
🦑|se|Mực|Squid|イカ|오징어|鱿鱼|ปลาหมึก
🐙|se|Bạch tuộc|Octopus|タコ|문어|章鱼|ปลาหมึกยักษ์
🪼|se|Sứa|Jellyfish|クラゲ|해파리|水母|แมงกะพรุน
🪸|se|San hô|Coral|サンゴ|산호|珊瑚|ปะการัง
🐚|se|Vỏ ốc biển|Spiral Shell|巻き貝|소라|海螺|เปลือกหอย
🦂|in|Bọ cạp|Scorpion|サソリ|전갈|蝎子|แมงป่อง
🕷️|in|Nhện|Spider|クモ|거미|蜘蛛|แมงมุม
🕸️|in|Mạng nhện|Spider Web|クモの巣|거미줄|蜘蛛网|ใยแมงมุม
🐌|in|Ốc sên|Snail|カタツムリ|달팽이|蜗牛|หอยทาก
🐜|in|Kiến|Ant|アリ|개미|蚂蚁|มด
🦗|in|Dế|Cricket|コオロギ|귀뚜라미|蟋蟀|จิ้งหรีด
🪲|in|Bọ cánh cứng|Beetle|甲虫|딱정벌레|甲虫|ด้วง
🦟|in|Muỗi|Mosquito|蚊|모기|蚊子|ยุง
🪳|in|Gián|Cockroach|ゴキブリ|바퀴벌레|蟑螂|แมลงสาบ
🪰|in|Ruồi|Fly|ハエ|파리|苍蝇|แมลงวัน
🐝|in|Ong mật|Honeybee|ミツバチ|꿀벌|蜜蜂|ผึ้ง
🐞|in|Bọ rùa|Lady Beetle|テントウムシ|무당벌레|瓢虫|เต่าทอง
🦋|in|Bướm|Butterfly|チョウ|나비|蝴蝶|ผีเสื้อ
🐛|in|Sâu bướm|Caterpillar|毛虫|애벌레|毛毛虫|หนอนผีเสื้อ
🪱|in|Giun|Worm|ミミズ|지렁이|蚯蚓|ไส้เดือน
🧂|ot|Muối|Salt|塩|소금|盐|เกลือ
🫙|ot|Hũ thủy tinh|Jar|瓶|유리병|罐子|โหล
🥢|ot|Đôi đũa|Chopsticks|箸|젓가락|筷子|ตะเกียบ
🍴|ot|Dao nĩa|Fork and Knife|ナイフとフォーク|포크와 나이프|刀叉|ส้อมและมีด
🥄|ot|Muỗng|Spoon|スプーン|숟가락|勺子|ช้อน
🔪|ot|Dao bếp|Kitchen Knife|包丁|식칼|菜刀|มีดทำครัว
🍽️|ot|Đĩa ăn|Plate with Cutlery|お皿|접시|餐盘|จานอาหาร
🪽|ot|Đôi cánh|Wing|翼|날개|翅膀|ปีก
🪶|ot|Lông vũ|Feather|羽根|깃털|羽毛|ขนนก
🫧|ot|Bong bóng|Bubbles|泡|거품|泡泡|ฟองสบู่
🦠|ot|Vi khuẩn|Microbe|微生物|미생물|微生物|จุลินทรีย์
🐾|ot|Dấu chân|Paw Prints|足あと|발자국|爪印|รอยเท้า
🐲|ot|Đầu rồng|Dragon Face|竜の顔|용 얼굴|龙头|หน้ามังกร
🐉|ot|Rồng|Dragon|ドラゴン|용|龙|มังกร
🦄|ot|Kỳ lân|Unicorn|ユニコーン|유니콘|独角兽|ยูนิคอร์น
🐦‍🔥|ot|Phượng hoàng|Phoenix|不死鳥|불사조|凤凰|นกฟีนิกซ์
🦖|ot|Khủng long bạo chúa|T-Rex|ティラノサウルス|티라노사우루스|霸王龙|ทีเร็กซ์
🦕|ot|Khủng long cổ dài|Sauropod|首長竜|용각류|蜥脚类恐龙|ไดโนเสาร์คอยาว
`;

/* Quốc kỳ: mã|cờ|mốc đơn|emoji món|Tên nước ×6|Món quốc gia ×6 */
const FLAG_TXT = `
VN|🇻🇳|1|🍜|Việt Nam|Vietnam|ベトナム|베트남|越南|เวียดนาม|Phở|Pho|フォー|쌀국수|河粉|เฝอ
JP|🇯🇵|2|🍣|Nhật Bản|Japan|日本|일본|日本|ญี่ปุ่น|Sushi|Sushi|寿司|스시|寿司|ซูชิ
KR|🇰🇷|3|🥬|Hàn Quốc|South Korea|韓国|대한민국|韩国|เกาหลีใต้|Kim chi|Kimchi|キムチ|김치|泡菜|กิมจิ
CN|🇨🇳|4|🥟|Trung Quốc|China|中国|중국|中国|จีน|Sủi cảo|Dumplings|餃子|만두|饺子|เกี๊ยว
TH|🇹🇭|5|🍲|Thái Lan|Thailand|タイ|태국|泰国|ไทย|Tom Yum|Tom Yum|トムヤムクン|똠얌꿍|冬阴功|ต้มยำกุ้ง
IT|🇮🇹|6|🍕|Ý|Italy|イタリア|이탈리아|意大利|อิตาลี|Pizza|Pizza|ピザ|피자|披萨|พิซซ่า
FR|🇫🇷|8|🥐|Pháp|France|フランス|프랑스|法国|ฝรั่งเศส|Bánh sừng bò|Croissant|クロワッサン|크루아상|可颂|ครัวซองต์
US|🇺🇸|10|🍔|Hoa Kỳ|United States|アメリカ|미국|美国|สหรัฐอเมริกา|Hamburger|Hamburger|ハンバーガー|햄버거|汉堡|แฮมเบอร์เกอร์
MX|🇲🇽|12|🌮|Mexico|Mexico|メキシコ|멕시코|墨西哥|เม็กซิโก|Taco|Tacos|タコス|타코|塔可|ทาโก้
IN|🇮🇳|14|🍛|Ấn Độ|India|インド|인도|印度|อินเดีย|Cà ri|Curry|カレー|커리|咖喱|แกงกะหรี่
ES|🇪🇸|16|🥘|Tây Ban Nha|Spain|スペイン|스페인|西班牙|สเปน|Paella|Paella|パエリア|파에야|西班牙海鲜饭|ปาเอยา
DE|🇩🇪|18|🥨|Đức|Germany|ドイツ|독일|德国|เยอรมนี|Bánh xoắn Pretzel|Pretzel|プレッツェル|프레첼|椒盐卷饼|เพรตเซล
GB|🇬🇧|20|🍟|Vương quốc Anh|United Kingdom|イギリス|영국|英国|สหราชอาณาจักร|Cá và khoai tây chiên|Fish and Chips|フィッシュ・アンド・チップス|피시 앤드 칩스|炸鱼薯条|ฟิชแอนด์ชิปส์
TR|🇹🇷|23|🥙|Thổ Nhĩ Kỳ|Türkiye|トルコ|튀르키예|土耳其|ตุรกี|Kebab|Kebab|ケバブ|케밥|烤肉串|เคบับ
GR|🇬🇷|26|🥗|Hy Lạp|Greece|ギリシャ|그리스|希腊|กรีซ|Salad Hy Lạp|Greek Salad|ギリシャサラダ|그리스 샐러드|希腊沙拉|สลัดกรีก
BR|🇧🇷|29|🥩|Brazil|Brazil|ブラジル|브라질|巴西|บราซิล|Thịt nướng Churrasco|Churrasco|シュラスコ|슈하스코|巴西烤肉|ชูร์ราสโก
ID|🇮🇩|32|🍳|Indonesia|Indonesia|インドネシア|인도네시아|印度尼西亚|อินโดนีเซีย|Cơm chiên Nasi goreng|Nasi Goreng|ナシゴレン|나시고렝|印尼炒饭|ข้าวผัดอินโดนีเซีย
MY|🇲🇾|35|🥥|Malaysia|Malaysia|マレーシア|말레이시아|马来西亚|มาเลเซีย|Cơm dừa Nasi lemak|Nasi Lemak|ナシレマ|나시 르막|椰浆饭|นาซิเลอมัก
PH|🇵🇭|40|🍗|Philippines|Philippines|フィリピン|필리핀|菲律宾|ฟิลิปปินส์|Gà Adobo|Chicken Adobo|チキンアドボ|치킨 아도보|阿斗波鸡|ไก่อะโดโบ
SG|🇸🇬|45|🦀|Singapore|Singapore|シンガポール|싱가포르|新加坡|สิงคโปร์|Cua sốt ớt|Chili Crab|チリクラブ|칠리 크랩|辣椒螃蟹|ปูผัดพริก
KH|🇰🇭|50|🐟|Campuchia|Cambodia|カンボジア|캄보디아|柬埔寨|กัมพูชา|Cá hấp Amok|Fish Amok|フィッシュアモック|피시 아목|阿莫克鱼|ปลาอาม็อก
LA|🇱🇦|55|🌿|Lào|Laos|ラオス|라오스|老挝|ลาว|Gỏi Larb|Larb|ラープ|랍|拉布沙拉|ลาบ
RU|🇷🇺|60|🍲|Nga|Russia|ロシア|러시아|俄罗斯|รัสเซีย|Súp Borscht|Borscht|ボルシチ|보르시|罗宋汤|บอร์ชท์
BE|🇧🇪|70|🧇|Bỉ|Belgium|ベルギー|벨기에|比利时|เบลเยียม|Bánh waffle|Waffles|ワッフル|와플|华夫饼|วาฟเฟิล
CH|🇨🇭|80|🫕|Thụy Sĩ|Switzerland|スイス|스위스|瑞士|สวิตเซอร์แลนด์|Lẩu phô mai Fondue|Cheese Fondue|チーズフォンデュ|치즈 퐁뒤|芝士火锅|ชีสฟองดู
CA|🇨🇦|90|🥞|Canada|Canada|カナダ|캐나다|加拿大|แคนาดา|Bánh kếp siro phong|Maple Pancakes|メープルパンケーキ|메이플 팬케이크|枫糖松饼|แพนเค้กเมเปิล
AU|🇦🇺|100|🥧|Úc|Australia|オーストラリア|호주|澳大利亚|ออสเตรเลีย|Bánh nướng nhân thịt|Meat Pie|ミートパイ|미트 파이|肉派|พายเนื้อ
EG|🇪🇬|120|🧆|Ai Cập|Egypt|エジプト|이집트|埃及|อียิปต์|Falafel|Falafel|ファラフェル|팔라펠|法拉费|ฟาลาเฟล
AR|🇦🇷|150|🥟|Argentina|Argentina|アルゼンチン|아르헨티나|阿根廷|อาร์เจนตินา|Bánh Empanada|Empanadas|エンパナーダ|엠파나다|恩潘纳达|เอมปานาดา
PT|🇵🇹|200|🥮|Bồ Đào Nha|Portugal|ポルトガル|포르투갈|葡萄牙|โปรตุเกส|Bánh tart trứng|Pastel de Nata|エッグタルト|에그타르트|葡式蛋挞|ทาร์ตไข่
`;

/* Danh hiệu theo cấp: [cấp, Tiếng Việt, English, 日本語, 한국어, 中文, ภาษาไทย] */
const TITLES = [
  [1, 'Thực khách mới', 'New Diner', '新米グルメ', '새내기 미식가', '美食新人', 'นักชิมมือใหม่'],
  [3, 'Người thích ăn ngon', 'Food Lover', '食いしん坊', '맛집 탐험가', '吃货', 'คนรักของอร่อย'],
  [5, 'Tín đồ ẩm thực', 'Foodie', 'グルメ通', '미식 매니아', '美食达人', 'สายกิน'],
  [8, 'Thợ săn món ngon', 'Taste Hunter', 'おいしいハンター', '맛 사냥꾼', '美味猎人', 'นักล่าความอร่อย'],
  [12, 'Sành ăn chuyên nghiệp', 'Gourmet', '美食家', '미식가', '美食家', 'นักชิมมืออาชีพ'],
  [16, 'Chuyên gia ẩm thực', 'Food Expert', '料理の達人', '요리 전문가', '美食专家', 'ผู้เชี่ยวชาญด้านอาหาร'],
  [20, 'Đại sứ ẩm thực', 'Food Ambassador', 'グルメ大使', '미식 대사', '美食大使', 'ทูตอาหาร'],
  [25, 'Huyền thoại ẩm thực', 'Food Legend', 'グルメの伝説', '미식 전설', '美食传奇', 'ตำนานอาหาร'],
  [30, 'Vua ẩm thực', 'Food King', 'グルメ王', '미식왕', '美食之王', 'ราชาแห่งอาหาร']
];

/* ---- Phân tích dữ liệu ---- */
const emojiKey = (e) => String(e).replace(/️/g, '');
const SHP_INFO = (() => {
  const m = new Map();
  SHP_INFO_TXT.trim().split('\n').forEach((ln) => {
    const p = ln.split('|');
    if (p.length >= 8) m.set(emojiKey(p[0]), { e: p[0], g: p[1], n: p.slice(2, 8) });
  });
  return m;
})();
/* Tự động lọc emoji trùng lặp, giữ lần xuất hiện đầu tiên */
const SHIPPERS = (() => {
  const seen = new Set(), out = [];
  SHIPPER_SRC.forEach((e) => {
    const k = emojiKey(e);
    if (!k || seen.has(k)) return;
    seen.add(k);
    const inf = SHP_INFO.get(k) || { e, g: 'ot', n: [e, e, e, e, e, e] };
    out.push({ e: inf.e, k, g: inf.g, n: inf.n });
  });
  return out;
})();
const SHP_BY = new Map(SHIPPERS.map((s) => [s.k, s]));
const shpOf = (e) => SHP_BY.get(emojiKey(e)) || null;
const FLAGS = FLAG_TXT.trim().split('\n').map((ln) => {
  const p = ln.split('|');
  return { c: p[0], f: p[1], m: Number(p[2]), de: p[3], n: p.slice(4, 10), dn: p.slice(10, 16) };
}).sort((a, b) => a.m - b.m);
const FLAG_BY = new Map(FLAGS.map((f) => [f.c, f]));

/* ---- Kiểm tra & làm sạch dữ liệu trò chơi (gọi khi tải, khi gộp bản sao lưu) ---- */
const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const newG = () => ({ v: 2, shp: [], flg: [], log: [], ld: [], od: [], ms: { d: '', c: 0 }, seen: {} });
function normG(g) {
  const out = newG();
  if (!g || typeof g !== 'object') return out;
  const num = (x) => (isFinite(Number(x)) ? Number(x) : 0);
  out.v = num(g.v) >= 2 ? 2 : 1;
  const ks = new Set();
  (Array.isArray(g.shp) ? g.shp : []).forEach((r) => {
    if (!Array.isArray(r)) return;
    const s = shpOf(r[0]);
    if (!s || ks.has(s.k)) return;
    ks.add(s.k); out.shp.push([s.e, num(r[1]), String(r[2] || '').slice(0, 20)]);
  });
  out.shp.sort((a, b) => a[1] - b[1]);
  const fs = new Set();
  (Array.isArray(g.flg) ? g.flg : []).forEach((r) => {
    if (!Array.isArray(r) || !FLAG_BY.has(r[0]) || fs.has(r[0])) return;
    fs.add(r[0]); out.flg.push([r[0], num(r[1]), String(r[2] || '').slice(0, 20), num(r[3])]);
  });
  out.flg.sort((a, b) => a[1] - b[1]);
  const ids = new Set();
  (Array.isArray(g.log) ? g.log : []).forEach((r) => {
    if (!Array.isArray(r) || typeof r[0] !== 'string' || !r[0] || ids.has(r[0])) return;
    ids.add(r[0]); out.log.push([r[0].slice(0, 60), Math.max(0, num(r[1])), Math.max(0, num(r[2])), num(r[3])]);
  });
  out.log.sort((a, b) => a[3] - b[3]);
  ['ld', 'od'].forEach((k) => {
    out[k] = [...new Set((Array.isArray(g[k]) ? g[k] : []).filter((d) => typeof d === 'string' && DAY_RE.test(d)))].sort().slice(-1000);
  });
  if (g.ms && typeof g.ms === 'object' && typeof g.ms.d === 'string') out.ms = { d: g.ms.d, c: g.ms.c ? 1 : 0 };
  if (g.seen && typeof g.seen === 'object') ['all', 'legacy'].forEach((k) => { if (g.seen[k]) out.seen[k] = 1; });
  return out;
}

/* ---------- Tiện ích ---------- */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ESC_MAP[c]);
const fmtRating = (r) => { const s = Number(r).toFixed(1); return L() === 'vi' ? s.replace('.', ',') : s; };
const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
const now = () => Date.now();
const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

function ago(ts) {
  const s = Math.max(0, Math.floor((now() - ts) / 1000));
  if (s < 10) return t('vừa xong');
  if (s < 60) return t('{n} giây trước', { n: s });
  const m = Math.floor(s / 60);
  if (m < 60) return t('{n} phút trước', { n: m });
  const h = Math.floor(m / 60);
  if (h < 24) return t('{n} giờ trước', { n: h });
  const d = Math.floor(h / 24);
  if (d < 7) return t('{n} ngày trước', { n: d });
  return new Date(ts).toLocaleDateString(loc());
}
function dateTime(t) {
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  if (L() !== 'vi') {
    try {
      const hm = d.toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit', hour12: false });
      const dt = d.toLocaleDateString(loc(), { year: 'numeric', month: '2-digit', day: '2-digit' });
      return `${hm} • ${dt}`;
    } catch (e) { /* dùng kiểu mặc định */ }
  }
  return `${p(d.getHours())}:${p(d.getMinutes())} • ${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`;
}
function mmss(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0');
}
function rndStr(n, chars) {
  chars = chars || 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const out = [];
  const buf = new Uint32Array(n);
  if (window.crypto && crypto.getRandomValues) crypto.getRandomValues(buf);
  else for (let i = 0; i < n; i++) buf[i] = Math.floor(Math.random() * 4294967296);
  for (let i = 0; i < n; i++) out.push(chars[buf[i] % chars.length]);
  return out.join('');
}
function uid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return rndStr(8, '0123456789abcdef') + '-' + rndStr(4, '0123456789abcdef') + '-' + rndStr(4, '0123456789abcdef') + '-' + rndStr(12, '0123456789abcdef');
}
const clone = (o) => JSON.parse(JSON.stringify(o));
const pageUrl = () => location.origin + location.pathname;

/* ---------- Icon (SVG) ---------- */
const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2.5 3h2.6l2.4 11.2a2 2 0 0 0 2 1.6h8.3a2 2 0 0 0 2-1.5L21.5 7H6"/>',
  cartPlus: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2.5 3h2.6l2.4 11.2a2 2 0 0 0 2 1.6h8.3a2 2 0 0 0 2-1.5L21.5 7H6"/><path d="M13.5 8v5M11 10.5h5"/>',
  back: '<path d="m15 18-6-6 6-6"/>',
  right: '<path d="m9 18 6-6-6-6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  type: '<path d="M4 7V5h16v2M9 19h6M12 5v14"/>',
  sort: '<path d="m3 8 4-4 4 4M7 4v16M21 16l-4 4-4-4M17 20V4"/>',
  sortDown: '<path d="m3 16 4 4 4-4M7 20V4M11 4h10M11 8h7M11 12h4"/>',
  sortUp: '<path d="m3 8 4-4 4 4M7 4v16M11 12h4M11 16h7M11 20h10"/>',
  share: '<circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/>',
  qr: '<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3h-3zM20 14v.01M14 20.5h.01M17.5 17.5H21V21h-3.5z"/>',
  x: '<path d="M18 6 6 18M6 6l12 12"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>',
  star: '<path d="m12 2.5 2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.4l-5.9 3.1 1.2-6.5L2.5 9.4l6.6-.9z"/>',
  check: '<path d="M20 6 9 17l-5-5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  trash: '<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8" cy="8" r="1.4" fill="currentColor"/><circle cx="16" cy="16" r="1.4" fill="currentColor"/><circle cx="12" cy="12" r="1.4" fill="currentColor"/><circle cx="16" cy="8" r="1.4" fill="currentColor"/><circle cx="8" cy="16" r="1.4" fill="currentColor"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  pin: '<path d="M12 22s7-6.2 7-12a7 7 0 1 0-14 0c0 5.8 7 12 7 12z"/><circle cx="12" cy="10" r="2.5"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
  alert: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5v5.5M12 16.5v.01"/>',
  checkc: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.7 2.7L16.5 9.5"/>',
  receipt: '<path d="M5 3h14v18l-2.5-1.5L14 21l-2-1.5L10 21l-2.5-1.5L5 21z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  package: '<path d="M21 8 12 3 3 8v8l9 5 9-5z"/><path d="m3 8 9 5 9-5M12 13v8M7.5 5.5l9 5"/>',
  bike: '<circle cx="5.5" cy="17" r="3"/><circle cx="18.5" cy="17" r="3"/><path d="M5.5 17h6l2.5-6h3l1.5 6M14 11l-1.5-4H10M16 7h2"/>',
  wallet: '<path d="M3 7a2 2 0 0 1 2-2h13v4"/><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M16 13.5h.01"/>',
  card: '<rect x="2.5" y="5" width="19" height="14" rx="2"/><path d="M2.5 10h19M6 15h4"/>',
  bank: '<path d="M3 10h18L12 4zM5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18"/>',
  cash: '<rect x="2.5" y="6" width="19" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 9v.01M18 15v.01"/>',
  coin: '<circle cx="12" cy="12" r="9"/><path d="M14.5 9.5c-.5-1-1.4-1.5-2.5-1.5-1.5 0-2.5.8-2.5 2s1 1.6 2.5 2 2.5.8 2.5 2-1 2-2.5 2c-1.2 0-2.1-.5-2.6-1.5M12 6.5V8M12 16v1.5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  monitor: '<rect x="2.5" y="4" width="19" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  tag: '<path d="M20.6 13.4 13.4 20.6a2 2 0 0 1-2.8 0L3 13V3h10l7.6 7.6a2 2 0 0 1 0 2.8z"/><circle cx="7.5" cy="7.5" r="1.5"/>',
  draft: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8M21 3v5h-5"/>',
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>'
};
const ic = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n] || ''}</svg>`;

/* ---------- Dữ liệu món ăn ---------- */
const MENU = [
  { id: 1, name: 'Phở bò', cat: 'bun', emoji: '🍜', rating: 5.0, price: 20000,
    img: 'https://i.ibb.co/G3RzLjMR/8ce5f8f6be5bef52542fd1aa5a12aca3.jpg',
    desc: 'Nước dùng hầm xương thơm quế hồi, bánh phở mềm cùng thịt bò ngọt mềm.',
    giavi: [['Chanh', 2000], ['Ớt tươi', 1000], ['Tương ớt', 2000], ['Tương đen', 2000]],
    ankem: [['Giá đỗ', 5000], ['Húng quế', 3000], ['Ngò gai', 2000], ['Hành lá, hành tây', 3000]] },
  { id: 2, name: 'Phở gà', cat: 'bun', emoji: '🍜', rating: 4.8, price: 50000,
    img: 'https://i.ibb.co/PskMvYD7/ef42d2b194710449677cd9dc51952a25.jpg',
    desc: 'Nước dùng gà thanh ngọt, thịt gà xé dai thơm, rắc hành lá tươi.',
    giavi: [['Chanh', 2000], ['Ớt tươi', 1000], ['Tiêu', 2000], ['Nước mắm', 2000]],
    ankem: [['Rau răm', 3000], ['Giá đỗ', 5000], ['Hành lá', 2000], ['Hành tây', 3000]] },
  { id: 3, name: 'Bánh mì thịt', cat: 'banh', emoji: '🥖', rating: 4.8, price: 35000,
    img: 'https://i.ibb.co/MxCsggdB/b6535a782fa6fb6e1991c15b44379edb.jpg',
    desc: 'Vỏ bánh giòn rụm, nhân thịt đậm đà, pate béo ngậy và rau thơm.',
    giavi: [['Tương ớt', 2000], ['Mayonnaise', 3000], ['Nước tương', 2000], ['Tiêu', 2000]],
    ankem: [['Dưa leo', 3000], ['Đồ chua', 5000], ['Ngò rí', 2000], ['Ớt tươi', 1000]] },
  { id: 4, name: 'Gỏi cuốn tôm thịt', cat: 'banh', emoji: '🥢', rating: 4.5, price: 45000,
    img: 'https://i.ibb.co/gMVgyh22/f7576bc886c91729b6853c4ae1fc91db-1.jpg',
    desc: 'Bánh tráng cuốn tôm, thịt luộc, bún và rau sống tươi mát.',
    giavi: [['Tương đậu phộng', 5000], ['Nước mắm', 2000], ['Chanh', 2000], ['Ớt tươi', 1000]],
    ankem: [['Rau sống', 5000], ['Xà lách', 3000], ['Hẹ', 2000], ['Bún tươi', 5000]] },
  { id: 5, name: 'Chả giò', cat: 'banh', emoji: '🥟', rating: 4.5, price: 50000,
    img: 'https://i.ibb.co/8GRQkdN/4543600e5521f8a2a5495edfabefd796.jpg',
    desc: 'Lớp vỏ chiên vàng giòn, nhân thịt, miến, mộc nhĩ đậm đà.',
    giavi: [['Nước mắm chua ngọt', 3000], ['Tương ớt', 2000], ['Ớt tươi', 1000], ['Tiêu', 2000]],
    ankem: [['Xà lách', 3000], ['Rau thơm', 3000], ['Dưa leo', 3000], ['Đồ chua', 5000]] },
  { id: 6, name: 'Bún chả', cat: 'bun', emoji: '🍢', rating: 4.3, price: 35000,
    img: 'https://i.ibb.co/8qmvXyJ/2f31148eb0fc332cbc552e720ad9bbfd.jpg',
    desc: 'Chả nướng than hoa thơm lừng, chấm nước mắm chua ngọt.',
    giavi: [['Nước mắm chua ngọt', 3000], ['Tỏi', 2000], ['Ớt tươi', 1000], ['Tiêu', 2000]],
    ankem: [['Bún tươi', 5000], ['Rau sống', 5000], ['Xà lách', 3000], ['Dưa leo', 3000]] },
  { id: 7, name: 'Bún bò Huế', cat: 'bun', emoji: '🌶️', rating: 4.9, price: 65000,
    img: 'https://i.ibb.co/pv9QhK4G/5fc8a0e23bae27ed6a2a5e71d03fda28.jpg',
    desc: 'Nước dùng đậm vị sả và mắm ruốc, sợi bún to, cay nồng xứ Huế.',
    giavi: [['Chanh', 2000], ['Sa tế', 3000], ['Nước mắm', 2000], ['Tiêu', 2000]],
    ankem: [['Rau muống bào', 5000], ['Bắp chuối bào', 5000], ['Giá đỗ', 5000], ['Rau thơm', 3000]] },
  { id: 8, name: 'Bún riêu', cat: 'bun', emoji: '🦀', rating: 4.2, price: 55000,
    img: 'https://i.ibb.co/dwC9rbCM/8fd71ff79967d4f3637eb280d893d3d3.jpg',
    desc: 'Riêu cua béo ngậy, cà chua chua dịu, nước dùng đỏ au.',
    giavi: [['Chanh', 2000], ['Mắm tôm', 3000], ['Ớt tươi', 1000], ['Tiêu', 2000]],
    ankem: [['Giá đỗ', 5000], ['Rau muống bào', 5000], ['Rau thơm', 3000], ['Bắp chuối bào', 5000]] },
  { id: 9, name: 'Bún mắm', cat: 'bun', emoji: '🐟', rating: 4.2, price: 50000,
    img: 'https://i.ibb.co/cXkXMCqh/4d042cf5df1726fc037ed775146f6933.jpg',
    desc: 'Nước lèo mắm cá thơm nồng, đậm đà kiểu miền Tây.',
    giavi: [['Chanh', 2000], ['Ớt tươi', 1000], ['Mắm nguyên chất', 3000], ['Tiêu', 2000]],
    ankem: [['Rau muống bào', 5000], ['Bắp chuối bào', 5000], ['Rau thơm', 3000], ['Giá đỗ', 5000]] },
  { id: 10, name: 'Bún cá', cat: 'bun', emoji: '🐠', rating: 4.3, price: 50000,
    img: 'https://i.ibb.co/LDbw04wf/045fbb9728ca44527dc8401a2d443242.jpg',
    desc: 'Chả cá chiên thơm, nước dùng thanh ngọt, ăn kèm rau tươi.',
    giavi: [['Chanh', 2000], ['Ớt tươi', 1000], ['Nước mắm', 2000], ['Tiêu', 2000]],
    ankem: [['Rau thơm', 3000], ['Giá đỗ', 5000], ['Bắp chuối bào', 5000], ['Rau muống bào', 5000]] },
  { id: 11, name: 'Bún thịt nướng', cat: 'bun', emoji: '🍖', rating: 4.2, price: 60000,
    img: 'https://i.ibb.co/1Gz6SDtm/5bd0fc60a67470f758be15c45c9cd061.jpg',
    desc: 'Thịt nướng sả thơm lừng trên bún tươi, rau sống, chan nước mắm chua ngọt.',
    giavi: [['Nước mắm chua ngọt', 3000], ['Tỏi', 2000], ['Ớt tươi', 1000], ['Tiêu', 2000]],
    ankem: [['Rau sống', 5000], ['Dưa leo', 3000], ['Đồ chua', 5000], ['Hành phi', 3000]] },
  { id: 12, name: 'Bún đậu mắm tôm', cat: 'bun', emoji: '🍱', rating: 4.0, price: 30000,
    img: 'https://i.ibb.co/5hT5BRMk/4d34169db7a17632a3ca0b807b87b82c.jpg',
    desc: 'Đậu hũ chiên vàng giòn, bún lá, chấm mắm tôm đánh chanh thơm nồng kiểu Hà Nội.',
    giavi: [['Mắm tôm', 3000], ['Chanh', 2000], ['Ớt tươi', 1000], ['Đường', 1000]],
    ankem: [['Rau sống', 5000], ['Dưa leo', 3000], ['Tía tô', 3000], ['Kinh giới', 3000]] },
  { id: 13, name: 'Cơm tấm', cat: 'com', emoji: '🍚', rating: 4.0, price: 15000,
    img: 'https://i.ibb.co/gqZy11N/1b88452c4b325f4ae3f2f541c1ae5c70.jpg',
    desc: 'Cơm tấm dẻo thơm, sườn nướng mật ong cháy cạnh, rưới mỡ hành, chấm nước mắm.',
    giavi: [['Nước mắm chua ngọt', 3000], ['Tương ớt', 2000], ['Ớt tươi', 1000], ['Tiêu', 2000]],
    ankem: [['Dưa leo', 3000], ['Đồ chua', 5000], ['Mỡ hành', 3000], ['Canh', 5000]] },
  { id: 14, name: 'Cơm gà', cat: 'com', emoji: '🍗', rating: 4.8, price: 35000,
    img: 'https://i.ibb.co/chxMBgWV/26772e2b7ec608e847b9fef808328bd4.jpg',
    desc: 'Cơm vàng óng nấu bằng nước luộc gà, thịt gà mềm ngọt, ăn kèm đồ chua.',
    giavi: [['Nước mắm', 2000], ['Tương ớt', 2000], ['Tiêu', 2000], ['Chanh', 2000]],
    ankem: [['Dưa leo', 3000], ['Đồ chua', 5000], ['Rau sống', 5000], ['Canh', 5000]] },
  { id: 15, name: 'Cơm chiên Dương Châu', cat: 'com', emoji: '🍳', rating: 5.0, price: 15000,
    img: 'https://i.ibb.co/20HnwBLf/d69887b12390ba2137675029fd2ae560.jpg',
    desc: 'Cơm chiên tơi hạt với trứng, lạp xưởng, tôm và rau củ nhiều màu.',
    giavi: [['Nước tương', 2000], ['Tương ớt', 2000], ['Tiêu', 2000], ['Tương cà', 2000]],
    ankem: [['Dưa leo', 3000], ['Cà chua', 3000], ['Đồ chua', 5000], ['Canh', 5000]] },
  { id: 16, name: 'Mì Quảng', cat: 'bun', emoji: '🍜', rating: 5.0, price: 35000,
    img: 'https://i.ibb.co/6RT9Rjv2/fa2154fc7678e0cd086958c2a2012f01.jpg',
    desc: 'Sợi mì vàng nghệ, ít nước dùng đậm đà, tôm thịt, đậu phộng rang và bánh tráng giòn.',
    giavi: [['Chanh', 2000], ['Ớt xanh', 1000], ['Nước mắm', 2000], ['Tiêu', 2000]],
    ankem: [['Rau sống', 5000], ['Bánh tráng nướng', 5000], ['Đậu phộng rang', 3000], ['Hành lá', 2000]] },
  { id: 17, name: 'Cao lầu', cat: 'bun', emoji: '🥢', rating: 4.6, price: 60000,
    img: 'https://i.ibb.co/d45hSKRj/d0641d0ac16fae23f7cb0ae8603834d4.jpg',
    desc: 'Đặc sản Hội An: sợi mì dai vàng, thịt xíu, rau sống và bánh đa chiên giòn.',
    giavi: [['Chanh', 2000], ['Ớt tươi', 1000], ['Nước tương', 2000], ['Tiêu', 2000]],
    ankem: [['Rau sống', 5000], ['Giá đỗ', 5000], ['Bánh đa chiên', 5000], ['Rau thơm', 3000]] },
  { id: 18, name: 'Hủ tiếu', cat: 'bun', emoji: '🍲', rating: 4.2, price: 20000,
    img: 'https://i.ibb.co/SDWdCf5N/c7cc7e1f51fe68fac7fe95ae4c55afd7-1.jpg',
    desc: 'Sợi hủ tiếu dai mềm, nước dùng xương ngọt thanh, thịt heo và tôm.',
    giavi: [['Chanh', 2000], ['Ớt tươi', 1000], ['Nước tương', 2000], ['Tiêu', 2000]],
    ankem: [['Giá đỗ', 5000], ['Hẹ', 2000], ['Rau xà lách', 3000], ['Tỏi phi', 3000]] },
  { id: 19, name: 'Hủ tiếu Nam Vang', cat: 'bun', emoji: '🦐', rating: 4.4, price: 70000,
    img: 'https://i.ibb.co/spgKS18L/d78f619fbe39f158c603913851de47d6.jpg',
    desc: 'Phiên bản Nam Vang đầy đặn: tôm, thịt bằm, gan, trứng cút trong nước dùng ngọt thanh.',
    giavi: [['Chanh', 2000], ['Ớt tươi', 1000], ['Nước tương', 2000], ['Tiêu', 2000]],
    ankem: [['Hẹ', 2000], ['Giá đỗ', 5000], ['Tỏi phi', 3000], ['Rau xà lách', 3000]] },
  { id: 20, name: 'Bánh cuốn', cat: 'banh', emoji: '🌯', rating: 4.8, price: 50000,
    img: 'https://i.ibb.co/B7jHR75/7bbd0f40d5dc4b2205ec43d37ffc11b7.jpg',
    desc: 'Bánh tráng hấp mỏng mịn, nhân thịt băm mộc nhĩ, rắc hành phi, chấm nước mắm.',
    giavi: [['Nước mắm chua ngọt', 3000], ['Ớt tươi', 1000], ['Tiêu', 2000], ['Chanh', 2000]],
    ankem: [['Chả lụa', 5000], ['Hành phi', 3000], ['Rau thơm', 3000], ['Giá đỗ', 5000]] },
  /* ----- Món ăn Nhật Bản ----- */
  { id: 21, name: 'Sushi', cat: 'mon', co: 'JP', emoji: '🍣', rating: 4.9, price: 255000,
    img: 'https://i.ibb.co/C3zBCRNL/33941fb6f3b5feaf113dcc510258203d.jpg',
    desc: 'Cơm trộn giấm dẻo thơm cùng cá hồi, cá ngừ tươi thái lát và rong biển giòn.',
    giavi: [['Wasabi', 5000], ['Nước tương Shoyu', 5000], ['Gừng hồng', 8000]],
    ankem: [['Súp miso', 20000], ['Salad rong biển', 25000], ['Trứng hấp Chawanmushi', 30000]] },
  { id: 22, name: 'Ramen', cat: 'bun', co: 'JP', emoji: '🍜', rating: 4.9, price: 170000,
    img: 'https://i.ibb.co/5Xfxs2Yk/2f1c205704c0630facebbbdcd16c3e1f.jpg',
    desc: 'Sợi mì vàng dai trong nước dùng xương hầm đậm đà, thịt heo Chashu và trứng lòng đào.',
    giavi: [['Tỏi', 3000], ['Dầu mè', 4000], ['Ớt cay', 3000], ['Tiêu', 2000]],
    ankem: [['Trứng ngâm', 15000], ['Thịt heo Chashu', 30000], ['Rong biển Nori', 8000], ['Hành lá', 5000]] },
  { id: 23, name: 'Tempura', cat: 'mon', co: 'JP', emoji: '🍤', rating: 4.8, price: 204000,
    img: 'https://i.ibb.co/nMdztX1Y/559cfd1ee2464cd276c38b18dc31febb.jpg',
    desc: 'Tôm và rau củ tẩm bột chiên giòn nhẹ, chấm nước Tentsuyu thanh ngọt.',
    giavi: [['Muối', 3000], ['Nước chấm Tentsuyu', 8000], ['Củ cải trắng bào', 5000]],
    ankem: [['Cơm trắng', 15000], ['Súp miso', 20000], ['Salad rau', 20000]] },
  { id: 24, name: 'Tonkatsu', cat: 'mon', co: 'JP', emoji: '🍖', rating: 4.8, price: 238000,
    img: 'https://i.ibb.co/KzVfWVST/e86ffef3377769b7c502567b2ef676cb.jpg',
    desc: 'Thăn heo tẩm bột chiên xù vàng giòn, bên trong mềm mọng, rưới sốt Tonkatsu.',
    giavi: [['Sốt Tonkatsu', 8000], ['Mù tạt', 4000], ['Muối', 2000]],
    ankem: [['Bắp cải thái sợi', 15000], ['Cơm trắng', 15000], ['Súp miso', 20000]] },
  { id: 25, name: 'Japanese Curry', cat: 'com', co: 'JP', emoji: '🍛', rating: 4.8, price: 153000,
    img: 'https://i.ibb.co/jvzz38pj/1c713f10ff38a3493adb7d3d482a49d7.jpg',
    desc: 'Cà ri Nhật sánh mịn, ngọt dịu với khoai tây, cà rốt và thịt, ăn cùng cơm trắng.',
    giavi: [['Bột cà ri', 5000], ['Ớt bột', 3000], ['Tiêu đen', 2000], ['Sốt cà ri thêm', 10000]],
    ankem: [['Trứng ốp la', 15000], ['Phô mai', 20000], ['Salad rau', 20000]] },
  { id: 26, name: 'Yakitori', cat: 'mon', co: 'JP', emoji: '🍡', rating: 4.7, price: 170000,
    img: 'https://i.ibb.co/TMQQ9GB7/98a77f4c9ed0f7877c5d028674d2d350.jpg',
    desc: 'Xiên gà nướng than hoa, phết sốt Tare ngọt mặn thơm lừng.',
    giavi: [['Sốt Tare', 8000], ['Muối', 2000], ['Bột ớt Shichimi', 5000]],
    ankem: [['Cơm trắng', 15000], ['Salad rau', 20000], ['Dưa muối', 10000]] },
  { id: 27, name: 'Udon', cat: 'bun', co: 'JP', emoji: '🍥', rating: 4.7, price: 119000,
    img: 'https://i.ibb.co/mFdLm200/7b57548f007bc2c76573fb42ae23f3d3.jpg',
    desc: 'Sợi mì Udon to, mềm dai trong nước dùng Dashi thanh nhẹ, rắc hành lá.',
    giavi: [['Nước tương', 5000], ['Bột ớt Shichimi', 5000], ['Hành lá', 5000]],
    ankem: [['Tempura tôm', 35000], ['Trứng', 15000], ['Rong biển', 8000]] },
  { id: 28, name: 'Soba', cat: 'bun', co: 'JP', emoji: '🥢', rating: 4.7, price: 170000,
    img: 'https://i.ibb.co/5WQhMn4c/af1d51357d5a1d85c8b8d32a6918fd38.jpg',
    desc: 'Mì kiều mạch mát lạnh, chấm nước Tsuyu cùng wasabi và hành lá.',
    giavi: [['Wasabi', 5000], ['Hành lá', 5000], ['Nước chấm Tsuyu', 8000]],
    ankem: [['Tempura', 30000], ['Trứng', 15000], ['Rong biển', 8000]] },
  { id: 29, name: 'Takoyaki', cat: 'mon', co: 'JP', emoji: '🐙', rating: 4.8, price: 102000,
    img: 'https://i.ibb.co/v4CwHMDD/27d7a8b3a58d8488c7f2c7d8c29dd438.jpg',
    desc: 'Bánh bạch tuộc viên nóng hổi, rưới sốt Takoyaki, mayonnaise và rắc rong biển.',
    giavi: [['Sốt Takoyaki', 5000], ['Mayonnaise Nhật', 5000], ['Rong biển bột', 3000]],
    ankem: [['Cá bào Katsuobushi', 8000], ['Salad rau', 15000], ['Súp miso', 20000]] },
  { id: 30, name: 'Okonomiyaki', cat: 'mon', co: 'JP', emoji: '🥞', rating: 4.8, price: 187000,
    img: 'https://i.ibb.co/qLVdd6S7/9622eed8c9af3883911c6e6005236a66.jpg',
    desc: 'Bánh xèo Nhật với bắp cải, thịt và hải sản, phủ sốt Okonomiyaki và cá bào.',
    giavi: [['Sốt Okonomiyaki', 8000], ['Mayonnaise Nhật', 5000], ['Rong biển bột', 3000]],
    ankem: [['Cá bào Katsuobushi', 8000], ['Salad rau', 15000], ['Kimchi', 15000]] },
  { id: 31, name: 'Gyudon', cat: 'com', co: 'JP', emoji: '🥩', rating: 4.7, price: 102000,
    img: 'https://i.ibb.co/ycM6rKKr/dddd8361d10a63ced690301df54253ec.jpg',
    desc: 'Thịt bò thái mỏng hầm cùng hành tây ngọt mềm, đặt trên bát cơm trắng nóng.',
    giavi: [['Gừng đỏ Beni Shoga', 5000], ['Bột ớt Shichimi', 5000], ['Nước tương', 3000]],
    ankem: [['Trứng lòng đào', 15000], ['Súp miso', 20000], ['Salad rau', 15000]] },
  { id: 32, name: 'Unagi Don', cat: 'com', co: 'JP', emoji: '🍱', rating: 4.9, price: 680000,
    img: 'https://i.ibb.co/r28Mp3Ck/67e8a1eed5931a462733759d6acc883e.jpg',
    desc: 'Lươn nướng phết sốt Kabayaki bóng đẹp, thơm béo, đặt trên cơm trắng dẻo.',
    giavi: [['Sốt Kabayaki', 15000], ['Bột tiêu Sansho', 8000], ['Nước tương', 5000]],
    ankem: [['Súp gan cá lươn', 35000], ['Dưa muối', 15000], ['Trứng hấp', 30000]] },
  { id: 33, name: 'Sukiyaki', cat: 'mon', co: 'JP', emoji: '🥘', rating: 4.9, price: 850000,
    img: 'https://i.ibb.co/Q3Mkq5Dn/d63bacb97eb3a7007fbc56dbc8326759.jpg',
    desc: 'Lẩu bò Nhật với thịt bò thái mỏng, đậu phụ, nấm và rau trong nước sốt ngọt mặn, chấm trứng.',
    giavi: [['Sốt Warishita', 15000], ['Nước tương', 5000], ['Đường', 3000]],
    ankem: [['Trứng', 15000], ['Đậu phụ', 25000], ['Nấm', 30000], ['Rau cải', 25000]] },
  { id: 34, name: 'Shabu-shabu', cat: 'mon', co: 'JP', emoji: '🍲', rating: 4.9, price: 765000,
    img: 'https://i.ibb.co/Z62bHt3f/7b17ebe5ffac069b5e207e8370e754fb.jpg',
    desc: 'Lẩu nhúng thịt bò thái mỏng trong nước dùng thanh, chấm sốt Ponzu hoặc sốt mè.',
    giavi: [['Nước chấm Ponzu', 10000], ['Sốt mè Goma', 12000], ['Ớt cay', 3000]],
    ankem: [['Đậu phụ', 25000], ['Nấm tổng hợp', 30000], ['Rau nhúng lẩu', 25000], ['Mì Udon', 20000]] },
  { id: 35, name: 'Onigiri', cat: 'com', co: 'JP', emoji: '🍙', rating: 4.6, price: 43000,
    img: 'https://i.ibb.co/tMtdpwL7/42a07c0930b0271a8f1025d39cdf4ba3.jpg',
    desc: 'Cơm nắm tam giác nhân cá hồi, bọc rong biển Nori giòn thơm.',
    giavi: [['Muối', 2000], ['Gia vị cơm Furikake', 5000], ['Mè rang', 3000]],
    ankem: [['Súp miso', 20000], ['Trứng cuộn Tamagoyaki', 20000], ['Dưa muối', 10000]] },
  { id: 36, name: 'Oden', cat: 'mon', co: 'JP', emoji: '🍢', rating: 4.6, price: 136000,
    img: 'https://i.ibb.co/NgGFHyWS/114e9d304e527aa42945d4880084d4dd.jpg',
    desc: 'Củ cải, trứng, chả cá và đậu phụ hầm lâu trong nước dùng Dashi thanh ngọt.',
    giavi: [['Mù tạt Karashi', 5000], ['Nước tương', 3000], ['Bột ớt Shichimi', 5000]],
    ankem: [['Củ cải trắng', 15000], ['Trứng luộc', 15000], ['Chả cá Nhật', 25000], ['Đậu phụ', 15000]] },
  { id: 37, name: 'Karaage', cat: 'mon', co: 'JP', emoji: '🍗', rating: 4.8, price: 153000,
    img: 'https://i.ibb.co/jkqxx8mS/f679ee3645d007ac5bd58a592f48428b.jpg',
    desc: 'Gà ướp gừng tỏi chiên giòn rụm bên ngoài, mọng nước bên trong.',
    giavi: [['Mayonnaise Nhật', 5000], ['Chanh', 5000], ['Tiêu đen', 2000], ['Muối', 2000]],
    ankem: [['Bắp cải thái sợi', 15000], ['Cơm trắng', 15000], ['Salad khoai tây', 20000]] },
  { id: 38, name: 'Katsudon', cat: 'com', co: 'JP', emoji: '🍚', rating: 4.8, price: 170000,
    img: 'https://i.ibb.co/sd1chPZZ/e5a863405e6816067d64acc6e42e8f92.jpg',
    desc: 'Thịt heo chiên xù nấu cùng trứng và hành tây, đặt trên bát cơm nóng.',
    giavi: [['Nước tương Shoyu', 5000], ['Rượu Mirin', 5000], ['Đường', 3000]],
    ankem: [['Súp miso', 20000], ['Dưa muối', 10000], ['Salad rau', 15000]] },
  { id: 39, name: 'Yakisoba', cat: 'bun', co: 'JP', emoji: '🥡', rating: 4.7, price: 119000,
    img: 'https://i.ibb.co/hFzr7hSK/4aaefa3a0f6032fac063f703a1c7d88c.jpg',
    desc: 'Mì xào kiểu Nhật với thịt heo, bắp cải, cà rốt và sốt Yakisoba đậm vị.',
    giavi: [['Sốt Yakisoba', 8000], ['Mayonnaise Nhật', 5000], ['Rong biển bột', 3000]],
    ankem: [['Cá bào Katsuobushi', 8000], ['Trứng', 15000], ['Gừng đỏ', 5000]] },
  { id: 40, name: 'Miso Soup', cat: 'mon', co: 'JP', emoji: '🥣', rating: 4.6, price: 51000,
    img: 'https://i.ibb.co/8nq79fdk/0d1c5f9a868650b8edc3b0c235102b95.jpg',
    desc: 'Súp tương Miso nấu với nước dùng Dashi, đậu phụ, rong biển Wakame và hành lá.',
    giavi: [['Tương Miso', 5000], ['Nước dùng Dashi', 5000], ['Hành lá', 3000]],
    ankem: [['Đậu phụ', 10000], ['Rong biển Wakame', 8000], ['Nấm', 15000]] }
];
/* Mỗi món thuộc một quốc gia (mã như bộ sưu tập quốc kỳ: VN, JP, KR…). Món chưa ghi → Việt Nam.
   Thêm món nước khác: ghi co: 'JP' … → nước đó tự hiện món, đặt món sẽ mở khóa quốc kỳ nước đó. */
MENU.forEach((d) => { if (!d.co) d.co = 'VN'; });
const byId = (id) => MENU.find((d) => d.id === Number(id));


const PAYS = [
  { k: 'cod', n: 'Thanh toán khi nhận hàng', icon: 'cash' },
  { k: 'wallet', n: 'Ví điện tử 1277Pay (ảo)', icon: 'wallet' },
  { k: 'card', n: 'Thẻ tín dụng / ghi nợ (ảo)', icon: 'card' },
  { k: 'bank', n: 'Chuyển khoản ngân hàng (ảo)', icon: 'bank' },
  { k: 'xu', n: 'Xu 1277 (ảo)', icon: 'coin' }
];
const payName = (k) => t((PAYS.find((p) => p.k === k) || PAYS[0]).n);

const SYS_FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, "Noto Sans", sans-serif';
const FONTS = [
  { k: 'system', n: 'Phông chữ hệ thống' },
  { k: 'bevn', n: 'Be Vietnam Pro', g: 'Be+Vietnam+Pro:wght@400;500;700;800' },
  { k: 'nunito', n: 'Nunito', g: 'Nunito:wght@400;600;800' },
  { k: 'quicksand', n: 'Quicksand', g: 'Quicksand:wght@400;600;700' },
  { k: 'montserrat', n: 'Montserrat', g: 'Montserrat:wght@400;600;800' },
  { k: 'roboto', n: 'Roboto', g: 'Roboto:wght@400;500;700;900' },
  { k: 'lexend', n: 'Lexend', g: 'Lexend:wght@400;600;800' },
  { k: 'comfortaa', n: 'Comfortaa', g: 'Comfortaa:wght@400;600;700' },
  { k: 'baloo', n: 'Baloo 2', g: 'Baloo+2:wght@400;600;800' },
  { k: 'lora', n: 'Lora', g: 'Lora:wght@400;600;700' },
  { k: 'playfair', n: 'Playfair Display', g: 'Playfair+Display:wght@400;700;800' },
  { k: 'merri', n: 'Merriweather', g: 'Merriweather:wght@400;700;900' },
  { k: 'dancing', n: 'Dancing Script', g: 'Dancing+Script:wght@400;700' },
  { k: 'pacifico', n: 'Pacifico', g: 'Pacifico' },
  { k: 'patrick', n: 'Patrick Hand', g: 'Patrick+Hand' }
];
const fontStack = (f) => (f && f.g ? `'${f.n}', ${SYS_FONT}` : SYS_FONT);

/* ---------- Lưu trữ an toàn trên trình duyệt ---------- */
const KEY = '1277foods.v1';
const DEF = {
  theme: 'system', font: 'system', fontScale: 0, sort: 'none',
  cart: [], recent: [], orders: [], drafts: [], checkout: null,
  vid: '', visitDone: false, lastCount: null, ordersTab: 'coming',
  lang: 'vi', cur: '', fx: null, co: 'VN', g: null, mt: 0, inst: 0, instHide: 0, pillHide: []
};
function loadState() {
  for (const k of [KEY, KEY + '.bak']) {
    try {
      const raw = localStorage.getItem(k);
      if (!raw) continue;
      const o = JSON.parse(raw);
      if (o && typeof o === 'object') {
        const s = Object.assign(clone(DEF), o);
        ['cart', 'recent', 'orders', 'drafts'].forEach((a) => { if (!Array.isArray(s[a])) s[a] = []; });
        s.cart = s.cart.filter((l) => l && byId(l.id) && l.qty > 0);
        if (!['vi', 'en', 'ja', 'ko', 'zh', 'th'].includes(s.lang)) s.lang = 'vi';
        if (!['', 'VND', 'USD', 'JPY', 'KRW', 'CNY', 'THB'].includes(s.cur)) s.cur = '';
        /* Đã bỏ đăng nhập Google: dọn thông tin tài khoản cũ */
        delete s.user;
        if (typeof s.co !== 'string' || !/^[A-Z]{2}$/.test(s.co)) s.co = 'VN';
        s.pillHide = Array.isArray(s.pillHide) ? s.pillHide.filter((x) => typeof x === 'string').slice(-30) : [];
        ['inst', 'instHide'].forEach((k) => { if (typeof s[k] !== 'number' || !isFinite(s[k]) || s[k] < 0) s[k] = 0; });
        s.gNew = !o.g;
        s.g = normG(o.g);
        return s;
      }
    } catch (e) { /* thử bản sao lưu */ }
  }
  const s = clone(DEF); s.g = newG(); s.gNew = true; return s;
}
let S = loadState();
let memOnly = false;
function save() {
  try {
    const raw = JSON.stringify(S);
    localStorage.setItem(KEY, raw);
    localStorage.setItem(KEY + '.bak', raw);
  } catch (e) {
    if (!memOnly) { memOnly = true; console.warn('Không lưu được vào trình duyệt:', e); }
  }
}

/* Trạng thái tạm (không cần lưu) */
const UI = { q: '', open: new Set(), sel: null, soft: false, trackStage: -1, rndId: null, spinning: false };

/* ---------- Giỏ hàng ---------- */
const lineKey = (id, gv, ak) => `${id}|${[...gv].sort((a, b) => a - b).join(',')}|${[...ak].sort((a, b) => a - b).join(',')}`;
function unitPrice(l) {
  const d = byId(l.id);
  if (!d) return 0;
  let p = d.price;
  (l.giavi || []).forEach((i) => { if (d.giavi[i]) p += d.giavi[i][1]; });
  (l.ankem || []).forEach((i) => { if (d.ankem[i]) p += d.ankem[i][1]; });
  return p;
}
function optText(l) {
  const d = byId(l.id);
  if (!d) return '';
  const g = (l.giavi || []).map((i) => d.giavi[i] && oName(d.giavi[i][0])).filter(Boolean);
  const a = (l.ankem || []).map((i) => d.ankem[i] && oName(d.ankem[i][0])).filter(Boolean);
  return `${t('Gia vị')}: ${g.length ? g.join(', ') : t('Không có')} • ${t('Ăn kèm')}: ${a.length ? a.join(', ') : t('Không có')}`;
}
const cartCount = () => S.cart.reduce((a, l) => a + l.qty, 0);
const activeOrders = () => S.orders.filter((o) => stageOf(o) < 3);

function stageOf(o, t) {
  const e = (t || now()) - o.created;
  return e < o.t1 ? 0 : e < o.t2 ? 1 : e < o.t3 ? 2 : 3;
}
const STAGES = [
  { t: 'Chờ xác nhận', s: 'Quán 1277 đang xác nhận đơn của bạn', icon: 'receipt' },
  { t: 'Chờ lấy hàng', s: 'Bếp đang nấu, tài xế đang tới quán lấy món', icon: 'package' },
  { t: 'Chờ giao hàng', s: 'Tài xế đang chạy tới Nhà mình', icon: 'bike' },
  { t: 'Đã giao hàng thành công', s: 'Chúc bạn ngon miệng! 😋', icon: 'checkc' }
];

/* ---------- Ngôn ngữ & Tiền tệ ---------- */
const LANGS = [
  { k: 'vi', n: 'Tiếng Việt', code: 'VI', loc: 'vi-VN', cur: 'VND' },
  { k: 'en', n: 'English', code: 'EN', loc: 'en-US', cur: 'USD' },
  { k: 'ja', n: '日本語', code: 'JA', loc: 'ja-JP', cur: 'JPY' },
  { k: 'ko', n: '한국어', code: 'KO', loc: 'ko-KR', cur: 'KRW' },
  { k: 'zh', n: '中文', code: 'ZH', loc: 'zh-CN', cur: 'CNY' },
  { k: 'th', n: 'ภาษาไทย', code: 'TH', loc: 'th-TH', cur: 'THB' }
];
/* Thứ tự bản dịch trong từ điển: [English, 日本語, 한국어, 中文, ภาษาไทย] */
const LANG_IDX = { en: 0, ja: 1, ko: 2, zh: 3, th: 4 };
/* Tỷ giá tham khảo (số ₫ cho 1 đơn vị, cuối 11/2026). Khi có mạng, trang tự lấy tỷ giá mới. */
const CURS = [
  { k: 'VND', s: '₫', d: 0, r: 1 },
  { k: 'USD', s: '$', d: 2, r: 26280 },
  { k: 'JPY', s: '¥', d: 0, r: 163 },
  { k: 'KRW', s: '₩', d: 0, r: 19 },
  { k: 'CNY', s: '¥', d: 2, r: 3812 },
  { k: 'THB', s: '฿', d: 2, r: 760 }
];
const FX_URL = 'https://open.er-api.com/v6/latest/VND';
const TR = {};       /* 'câu tiếng Việt' → [en, ja, ko, zh, th] */
const DISH_TR = {};  /* id món → { n: [tên...], d: [mô tả...] } */
const OPT_TR = {};   /* 'tên gia vị / ăn kèm' → [en, ja, ko, zh, th] */

const L = () => (S && LANGS.some((l) => l.k === S.lang) ? S.lang : 'vi');
const langInfo = () => LANGS.find((l) => l.k === L()) || LANGS[0];
const loc = () => langInfo().loc;
const li = () => LANG_IDX[L()];
function t(key, vars) {
  let s = key;
  const i = li();
  if (i != null) { const e = TR[key]; if (e && e[i]) s = e[i]; }
  if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(vars, k) ? String(vars[k]) : m));
  return s;
}
function dName(d) {
  if (!d) return '';
  const i = li(), e = DISH_TR[d.id];
  return (i != null && e && e.n[i]) || d.name;
}
function dDesc(d) {
  if (!d) return '';
  const i = li(), e = DISH_TR[d.id];
  return (i != null && e && e.d[i]) || d.desc;
}
function oName(n) {
  const i = li(), e = OPT_TR[n];
  return (i != null && e && e[i]) || n;
}
/* Tên món trong đơn hàng đã lưu (đơn cũ vẫn hiện đúng) */
const itName = (it) => (byId(it.id) ? dName(byId(it.id)) : it.name || '');
const numFmt = (n) => Number(n).toLocaleString(loc());

/* Tiền tệ: giá gốc luôn tính bằng ₫, chỉ quy đổi khi hiển thị */
function curInfo() {
  const k = S.cur || langInfo().cur;
  return CURS.find((c) => c.k === k) || CURS[0];
}
function rateOf(c) {
  const r = S.fx && S.fx.r && Number(S.fx.r[c.k]);
  return r && r > c.r * 0.4 && r < c.r * 2.5 ? r : c.r;
}
function fmtCur(vnd, c) {
  const v = c.k === 'VND' ? Math.round(vnd) : vnd / rateOf(c);
  const s = Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: c.d, maximumFractionDigits: c.d });
  return (v < 0 ? '-' : '') + c.s + s;
}
const fmt = (n) => fmtCur(Number(n) || 0, curInfo());
function fxNote() {
  const c = curInfo();
  if (c.k === 'VND') return esc(t('Giá gốc của món ăn tính bằng Việt Nam Đồng (₫).'));
  const live = !!(S.fx && S.fx.r && S.fx.r[c.k]);
  return `1 ${c.k} ≈ ₫${Math.round(rateOf(c)).toLocaleString('en-US')} • ${esc(t('Tỷ giá tham khảo'))}` +
    (live ? ` • <a href="https://www.exchangerate-api.com" target="_blank" rel="noopener">Rates By Exchange Rate API</a>` : '');
}
let fxBusy = false;
async function refreshFx(force) {
  if (fxBusy || !navigator.onLine) return;
  if (!force && S.fx && S.fx.t && now() - S.fx.t < 6 * 3600000) return;
  fxBusy = true;
  const ctl = 'AbortController' in window ? new AbortController() : null;
  const to = setTimeout(() => ctl && ctl.abort(), 9000);
  try {
    const res = await fetch(FX_URL, { cache: 'no-store', signal: ctl ? ctl.signal : undefined });
    const j = await res.json();
    if (!j || j.result !== 'success' || !j.rates) return;
    const r = {};
    CURS.forEach((c) => { const x = Number(j.rates[c.k]); if (c.k !== 'VND' && x > 0 && isFinite(x)) r[c.k] = 1 / x; });
    if (!Object.keys(r).length) return;
    const before = fmt(100000);
    S.fx = { t: now(), r };
    save();
    if (fmt(100000) !== before && typeof onFxChange === 'function') onFxChange();
  } catch (e) { /* dùng tỷ giá tham khảo */ } finally { clearTimeout(to); fxBusy = false; }
}

/* ---------- Từ điển (1/4): [English, 日本語, 한국어, 中文, ภาษาไทย] ---------- */
Object.assign(TR, {
  "vừa xong": ["just now", "たった今", "방금", "刚刚", "เมื่อสักครู่"],
  "{n} giây trước": ["{n}s ago", "{n}秒前", "{n}초 전", "{n}秒前", "{n} วินาทีที่แล้ว"],
  "{n} phút trước": ["{n} min ago", "{n}分前", "{n}분 전", "{n}分钟前", "{n} นาทีที่แล้ว"],
  "{n} giờ trước": ["{n}h ago", "{n}時間前", "{n}시간 전", "{n}小时前", "{n} ชั่วโมงที่แล้ว"],
  "{n} ngày trước": ["{n}d ago", "{n}日前", "{n}일 전", "{n}天前", "{n} วันที่แล้ว"],
  "Gia vị": ["Seasoning", "調味料", "양념", "调料", "เครื่องปรุง"],
  "Không có": ["None", "なし", "없음", "无", "ไม่มี"],
  "Ăn kèm": ["Sides", "付け合わせ", "곁들임", "配菜", "เครื่องเคียง"],
  "Giá gốc của món ăn tính bằng Việt Nam Đồng (₫).": ["Original prices are in Vietnamese Dong (₫).", "元の価格はベトナムドン（₫）です。", "원래 가격은 베트남 동(₫)입니다.", "原价以越南盾（₫）计算。", "ราคาเดิมเป็นเงินด่องเวียดนาม (₫)"],
  "Tỷ giá tham khảo": ["Reference rate", "参考レート", "참고 환율", "参考汇率", "อัตราแลกเปลี่ยนอ้างอิง"],
  "{r} sao": ["{r} stars", "星{r}", "별점 {r}", "{r}星", "{r} ดาว"],
  "Giỏ hàng": ["Cart", "カート", "장바구니", "购物车", "ตะกร้า"],
  "Quay lại": ["Back", "戻る", "뒤로", "返回", "กลับ"],
  "Trang giả lập vui vẻ: không giao hàng thật, không thu tiền thật.": ["A just-for-fun simulator: no real delivery, no real payment.", "お遊びのシミュレーターです：実際の配達も支払いもありません。", "재미로 만든 시뮬레이터: 실제 배달도, 실제 결제도 없어요.", "娱乐模拟网站：不真实配送，不真实收费。", "เว็บจำลองเพื่อความสนุก: ไม่มีการจัดส่งจริง ไม่มีการเก็บเงินจริง"],
  "Đang trực tuyến": ["Online", "オンライン", "온라인", "在线", "ออนไลน์"],
  "Ngoại tuyến – vẫn dùng bình thường": ["Offline – still works normally", "オフライン – 通常どおり使えます", "오프라인 – 그대로 사용할 수 있어요", "离线 – 仍可正常使用", "ออฟไลน์ – ยังใช้งานได้ตามปกติ"],
  "Xem {n}": ["View {n}", "{n}を見る", "{n} 보기", "查看{n}", "ดู {n}"],
  "Thêm {n} vào giỏ": ["Add {n} to cart", "{n}をカートに追加", "{n} 장바구니에 담기", "将{n}加入购物车", "เพิ่ม {n} ลงตะกร้า"],
  "Không tìm thấy món nào": ["No dishes found", "料理が見つかりません", "찾는 메뉴가 없어요", "未找到菜品", "ไม่พบเมนู"],
  "Không có món phù hợp với “{q}”. Thử từ khoá khác nhé!": ["Nothing matches “{q}”. Try another keyword!", "「{q}」に一致する料理はありません。別のキーワードを試してください！", "“{q}”에 맞는 메뉴가 없어요. 다른 검색어로 찾아보세요!", "没有与“{q}”匹配的菜品，换个关键词试试吧！", "ไม่มีเมนูที่ตรงกับ “{q}” ลองคำค้นอื่นนะ!"],
  "Chưa có món": ["No dishes yet", "料理はまだありません", "아직 메뉴가 없어요", "暂无菜品", "ยังไม่มีเมนู"],
  "Danh sách đang trống.": ["The list is empty.", "リストは空です。", "목록이 비어 있어요.", "列表为空。", "รายการว่างเปล่า"],
  "Trình duyệt này không hỗ trợ thông báo": ["This browser doesn't support notifications", "このブラウザは通知に対応していません", "이 브라우저는 알림을 지원하지 않아요", "此浏览器不支持通知", "เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน"],
  "Thông báo giao hàng": ["Delivery notifications", "配達通知", "배달 알림", "送达通知", "การแจ้งเตือนการจัดส่ง"],
  "báo cả khi đã thoát trình duyệt": ["even after closing the browser", "ブラウザを閉じても届きます", "브라우저를 닫아도 알려 드려요", "关闭浏览器后也会提醒", "แจ้งแม้ปิดเบราว์เซอร์แล้ว"],
  "Đã bật": ["On", "オン", "켜짐", "已开启", "เปิดแล้ว"],
  "Thông báo đang bị chặn – mở cài đặt trang web của trình duyệt để cho phép": ["Notifications are blocked – allow them in your browser's site settings", "通知がブロックされています – ブラウザのサイト設定で許可してください", "알림이 차단되어 있어요 – 브라우저의 사이트 설정에서 허용해 주세요", "通知已被阻止 – 请在浏览器的网站设置中允许", "การแจ้งเตือนถูกบล็อก – เปิดอนุญาตได้ในการตั้งค่าเว็บไซต์ของเบราว์เซอร์"],
  "Nhận thông báo khi giao hàng thành công": ["Get notified when your order is delivered", "配達完了時に通知を受け取る", "배달이 완료되면 알림 받기", "送达成功时接收通知", "รับการแจ้งเตือนเมื่อจัดส่งสำเร็จ"],
  "Bật": ["Turn on", "オンにする", "켜기", "开启", "เปิด"],
  "Cỡ chữ hiện tại: {v}": ["Current text size: {v}", "現在の文字サイズ：{v}", "현재 글자 크기: {v}", "当前字号：{v}", "ขนาดตัวอักษรปัจจุบัน: {v}"],
  "Giao diện": ["Appearance", "表示モード", "화면 모드", "外观", "ธีม"],
  "Sáng": ["Light", "ライト", "라이트", "浅色", "สว่าง"],
  "Tối": ["Dark", "ダーク", "다크", "深色", "มืด"],
  "Hệ thống": ["System", "システム", "시스템", "跟随系统", "ตามระบบ"],
  "Thông báo": ["Notifications", "通知", "알림", "通知", "การแจ้งเตือน"],
  "Đổi cỡ chữ": ["Text size", "文字サイズ", "글자 크기", "字号", "ขนาดตัวอักษร"],
  "Giảm cỡ chữ": ["Smaller text", "文字を小さく", "글자 작게", "缩小字号", "ลดขนาดตัวอักษร"],
  "Mặc định": ["Default", "標準", "기본", "默认", "ค่าเริ่มต้น"],
  "Tăng cỡ chữ": ["Larger text", "文字を大きく", "글자 크게", "放大字号", "เพิ่มขนาดตัวอักษร"],
  "Chia sẻ ngay": ["Share now", "今すぐシェア", "지금 공유", "立即分享", "แชร์เลย"],
  "Sao chép link": ["Copy link", "リンクをコピー", "링크 복사", "复制链接", "คัดลอกลิงก์"],
  "Mã QR code": ["QR code", "QRコード", "QR 코드", "二维码", "คิวอาร์โค้ด"],
  "Nhấn để mở toàn màn hình": ["Tap to open full screen", "タップで全画面表示", "눌러서 전체 화면으로 보기", "点击全屏打开", "แตะเพื่อเปิดเต็มจอ"],
  "Mã QR của trang": ["QR code for this page", "このページのQRコード", "이 페이지의 QR 코드", "本页面二维码", "คิวอาร์โค้ดของหน้านี้"],
  "Mở hình ảnh mã QR": ["Open QR code image", "QRコード画像を開く", "QR 코드 이미지 열기", "打开二维码图片", "เปิดรูปคิวอาร์โค้ด"],
  "Quét để mở trang trên máy khác": ["Scan to open on another device", "スキャンして別の端末で開く", "스캔해서 다른 기기에서 열기", "扫码在其他设备上打开", "สแกนเพื่อเปิดบนเครื่องอื่น"],
  "Đã xem {t}": ["Viewed {t}", "{t}に閲覧", "{t} 봄", "{t}看过", "ดูเมื่อ {t}"],
  "Bạn chưa xem món nào. Chạm vào một món bên dưới để bắt đầu nhé! 👇": ["You haven't viewed any dishes yet. Tap one below to start! 👇", "まだ料理を見ていません。下の料理をタップしてみましょう！👇", "아직 본 메뉴가 없어요. 아래 메뉴를 눌러 시작해 보세요! 👇", "你还没有看过任何菜品，点击下方菜品开始吧！👇", "คุณยังไม่ได้ดูเมนูไหนเลย แตะเมนูด้านล่างเพื่อเริ่มกันเลย! 👇"],
  "Trang chủ": ["Home", "ホーム", "홈", "首页", "หน้าแรก"],
  "Tìm kiếm": ["Search", "検索", "검색", "搜索", "ค้นหา"],
  "Tìm kiếm món ăn": ["Search dishes", "料理を検索", "메뉴 검색", "搜索菜品", "ค้นหาเมนู"],
  "Đặt Đồ Ăn Ảo – Chỉ Vui, Không Lo Gì Cả": ["Virtual Food Ordering – Just for Fun, Zero Worries", "バーチャル料理注文 – 楽しむだけ、心配ゼロ", "가상 음식 주문 – 재미만 있고 걱정은 없어요", "虚拟点餐 – 只为开心，毫无负担", "สั่งอาหารเสมือน – สนุกอย่างเดียว ไม่ต้องกังวลอะไรเลย"],
  "Lượt truy cập": ["Visits", "訪問数", "방문 수", "访问量", "จำนวนผู้เข้าชม"]
});

/* ---------- Từ điển (2/4) ---------- */
Object.assign(TR, {
  "Đơn hàng": ["Orders", "注文", "주문", "订单", "คำสั่งซื้อ"],
  "Chọn ngẫu nhiên": ["Random pick", "ランダムに選ぶ", "랜덤 선택", "随机挑选", "สุ่มเลือก"],
  "Sáng / Tối / Hệ thống": ["Light / Dark / System", "ライト / ダーク / システム", "라이트 / 다크 / 시스템", "浅色 / 深色 / 跟随系统", "สว่าง / มืด / ตามระบบ"],
  "Ngôn ngữ": ["Language", "言語", "언어", "语言", "ภาษา"],
  "Tiền tệ": ["Currency", "通貨", "통화", "货币", "สกุลเงิน"],
  "Đổi phông chữ": ["Change font", "フォント変更", "글꼴 변경", "更换字体", "เปลี่ยนฟอนต์"],
  "Phông chữ & cỡ chữ": ["Font & text size", "フォントと文字サイズ", "글꼴 및 글자 크기", "字体和字号", "ฟอนต์และขนาดตัวอักษร"],
  "Phông chữ hệ thống": ["System font", "システムフォント", "시스템 글꼴", "系统字体", "ฟอนต์ของระบบ"],
  "Sắp xếp": ["Sort", "並べ替え", "정렬", "排序", "เรียงลำดับ"],
  "Chia sẻ": ["Share", "シェア", "공유", "分享", "แชร์"],
  "Gửi trang & mã QR": ["Send link & QR code", "リンクとQRコードを送る", "링크 및 QR 코드 보내기", "发送链接和二维码", "ส่งลิงก์และคิวอาร์โค้ด"],
  "Xem gần đây": ["Recently viewed", "最近見た料理", "최근 본 메뉴", "最近浏览", "ดูล่าสุด"],
  "Xem thêm": ["See more", "もっと見る", "더 보기", "查看更多", "ดูเพิ่มเติม"],
  "{n} món": ["{n} items", "{n}品", "{n}개", "{n}道", "{n} รายการ"],
  "Giá: Cao đến Thấp": ["Price: High to Low", "価格：高い順", "가격: 높은 순", "价格：从高到低", "ราคา: สูงไปต่ำ"],
  "Giá: Thấp đến Cao": ["Price: Low to High", "価格：安い順", "가격: 낮은 순", "价格：从低到高", "ราคา: ต่ำไปสูง"],
  "Đã bỏ sắp xếp": ["Sorting cleared", "並べ替えを解除しました", "정렬을 해제했어요", "已取消排序", "ยกเลิกการเรียงลำดับแล้ว"],
  "Xóa lịch sử xem": ["Clear history", "閲覧履歴を消去", "기록 지우기", "清除浏览记录", "ล้างประวัติการดู"],
  "Chưa xem món nào": ["Nothing viewed yet", "まだ何も見ていません", "아직 본 메뉴가 없어요", "还没有浏览过菜品", "ยังไม่ได้ดูเมนูใด"],
  "Các món bạn đã xem sẽ hiện ở đây kèm thời gian xem.": ["Dishes you view will appear here with the time you viewed them.", "見た料理が閲覧時間とともにここに表示されます。", "본 메뉴가 본 시간과 함께 여기에 표시돼요.", "你浏览过的菜品会连同浏览时间显示在这里。", "เมนูที่คุณดูจะแสดงที่นี่พร้อมเวลาที่ดู"],
  "Khám phá món ngon": ["Explore dishes", "おいしい料理を探す", "맛있는 메뉴 둘러보기", "探索美食", "สำรวจเมนูอร่อย"],
  "(chọn nhiều được)": ["(choose any)", "（複数選択可）", "(여러 개 선택 가능)", "（可多选）", "(เลือกได้หลายอย่าง)"],
  "Ảnh {n}": ["Photo {n}", "写真{n}", "사진 {n}", "图片{n}", "รูปที่ {n}"],
  "Đánh giá": ["Rating", "評価", "평점", "评分", "คะแนน"],
  "Số lượng": ["Quantity", "数量", "수량", "数量", "จำนวน"],
  "Giảm": ["Decrease", "減らす", "줄이기", "减少", "ลด"],
  "Tăng": ["Increase", "増やす", "늘리기", "增加", "เพิ่ม"],
  "Tạm tính": ["Subtotal", "小計", "소계", "小计", "ยอดรวมย่อย"],
  "Thêm vào Giỏ hàng": ["Add to Cart", "カートに追加", "장바구니 담기", "加入购物车", "เพิ่มลงตะกร้า"],
  "Mua ngay": ["Buy now", "今すぐ購入", "바로 구매", "立即购买", "ซื้อเลย"],
  "Không tìm thấy": ["Not found", "見つかりません", "찾을 수 없음", "未找到", "ไม่พบ"],
  "Không tìm thấy trang": ["Page not found", "ページが見つかりません", "페이지를 찾을 수 없어요", "页面不存在", "ไม่พบหน้านี้"],
  "Trang bạn mở không tồn tại hoặc đã bị xoá.": ["The page you opened doesn't exist or has been removed.", "開いたページは存在しないか、削除されました。", "연 페이지가 없거나 삭제되었어요.", "你打开的页面不存在或已被删除。", "หน้าที่คุณเปิดไม่มีอยู่หรือถูกลบไปแล้ว"],
  "Về trang chủ": ["Go home", "ホームへ", "홈으로", "返回首页", "กลับหน้าแรก"],
  "Giỏ hàng ({n})": ["Cart ({n})", "カート（{n}）", "장바구니 ({n})", "购物车（{n}）", "ตะกร้า ({n})"],
  "Giỏ hàng đang trống": ["Your cart is empty", "カートは空です", "장바구니가 비어 있어요", "购物车是空的", "ตะกร้าว่างเปล่า"],
  "Thêm vài món ngon vào giỏ rồi quay lại đây nhé!": ["Add some tasty dishes, then come back here!", "おいしい料理をカートに入れてから戻ってきてね！", "맛있는 메뉴를 담고 다시 와 주세요!", "先加几道美食到购物车再回来吧！", "เพิ่มเมนูอร่อยลงตะกร้าแล้วกลับมาที่นี่นะ!"],
  "Chọn món": ["Select item", "商品を選択", "메뉴 선택", "选择菜品", "เลือกเมนู"],
  "Xóa món": ["Remove item", "商品を削除", "메뉴 삭제", "删除菜品", "ลบเมนู"],
  "Tất cả": ["All", "すべて", "전체", "全选", "ทั้งหมด"],
  "Tổng cộng": ["Total", "合計", "합계", "合计", "ยอดรวม"],
  "Mua hàng ({n})": ["Checkout ({n})", "購入する（{n}）", "구매하기 ({n})", "去结算（{n}）", "สั่งซื้อ ({n})"],
  "Thanh toán": ["Checkout", "お支払い", "결제", "结算", "ชำระเงิน"],
  "Chưa có món để thanh toán": ["Nothing to check out yet", "支払う料理がまだありません", "결제할 메뉴가 아직 없어요", "暂无可结算的菜品", "ยังไม่มีเมนูให้ชำระเงิน"],
  "Hãy chọn món trong giỏ hàng hoặc bấm “Mua ngay” ở một món bất kỳ.": ["Select items in your cart or tap “Buy now” on any dish.", "カートで料理を選ぶか、料理の「今すぐ購入」をタップしてください。", "장바구니에서 메뉴를 선택하거나 메뉴에서 “바로 구매”를 눌러 주세요.", "请在购物车中选择菜品，或在任意菜品上点击“立即购买”。", "เลือกเมนูในตะกร้า หรือแตะ “ซื้อเลย” ที่เมนูใดก็ได้"],
  "Tới giỏ hàng": ["Go to cart", "カートへ", "장바구니로", "前往购物车", "ไปที่ตะกร้า"]
});

/* ---------- Từ điển (3/4) ---------- */
Object.assign(TR, {
  "Địa chỉ Giao hàng": ["Delivery address", "お届け先", "배달 주소", "收货地址", "ที่อยู่จัดส่ง"],
  "Nhà mình": ["My Home", "わが家", "우리 집", "我家", "บ้านเรา"],
  "Địa chỉ tượng trưng – trang không dùng địa chỉ thật của bạn hay của bất kỳ ai.": ["A symbolic address – this site never uses your or anyone's real address.", "象徴的な住所です – 本サイトはあなたや他人の実際の住所を使いません。", "상징적인 주소예요 – 이 사이트는 당신이나 누구의 실제 주소도 사용하지 않아요.", "象征性地址 – 本网站不会使用你或任何人的真实地址。", "ที่อยู่สมมติ – เว็บนี้ไม่ใช้ที่อยู่จริงของคุณหรือของใครเลย"],
  "Món đã chọn ({n})": ["Selected items ({n})", "選んだ料理（{n}）", "선택한 메뉴 ({n})", "已选菜品（{n}）", "เมนูที่เลือก ({n})"],
  "Phương thức thanh toán": ["Payment method", "お支払い方法", "결제 수단", "支付方式", "วิธีชำระเงิน"],
  "Thanh toán khi nhận hàng": ["Cash on delivery", "代金引換", "만나서 결제", "货到付款", "เก็บเงินปลายทาง"],
  "Ví điện tử 1277Pay (ảo)": ["1277Pay e-wallet (virtual)", "1277Pay電子マネー（仮想）", "1277Pay 전자지갑 (가상)", "1277Pay电子钱包（虚拟）", "อีวอลเล็ต 1277Pay (เสมือน)"],
  "Thẻ tín dụng / ghi nợ (ảo)": ["Credit / debit card (virtual)", "クレジット / デビットカード（仮想）", "신용 / 체크카드 (가상)", "信用卡 / 借记卡（虚拟）", "บัตรเครดิต / เดบิต (เสมือน)"],
  "Chuyển khoản ngân hàng (ảo)": ["Bank transfer (virtual)", "銀行振込（仮想）", "계좌이체 (가상)", "银行转账（虚拟）", "โอนผ่านธนาคาร (เสมือน)"],
  "Xu 1277 (ảo)": ["1277 Coins (virtual)", "1277コイン（仮想）", "1277 코인 (가상)", "1277金币（虚拟）", "เหรียญ 1277 (เสมือน)"],
  "Tạm tính ({n} món)": ["Subtotal ({n} items)", "小計（{n}品）", "소계 ({n}개)", "小计（{n}道）", "ยอดรวมย่อย ({n} รายการ)"],
  "Phí giao hàng": ["Delivery fee", "配達料", "배달비", "配送费", "ค่าจัดส่ง"],
  "Miễn phí": ["Free", "無料", "무료", "免费", "ฟรี"],
  "Giảm giá": ["Discount", "割引", "할인", "优惠", "ส่วนลด"],
  "Đặt hàng": ["Place order", "注文する", "주문하기", "提交订单", "สั่งซื้อ"],
  "Đặt hàng thành công! Đang chờ quán xác nhận…": ["Order placed! Waiting for the restaurant to confirm…", "注文しました！お店の確認を待っています…", "주문 완료! 가게의 확인을 기다리는 중…", "下单成功！正在等待商家确认…", "สั่งซื้อสำเร็จ! กำลังรอร้านยืนยัน…"],
  "và {n} món khác": ["and {n} more", "ほか{n}品", "외 {n}개", "等{n}道菜", "และอีก {n} รายการ"],
  "Giao tới sau {t}": ["Arrives in {t}", "あと{t}でお届け", "{t} 후 도착", "{t}后送达", "จะถึงใน {t}"],
  "Tổng": ["Total", "合計", "합계", "合计", "รวม"],
  "Đang đến": ["On the way", "配達中", "배달 중", "配送中", "กำลังมา"],
  "Deal đã mua": ["Bought deals", "購入済み", "구매한 딜", "已购商品", "ดีลที่ซื้อแล้ว"],
  "Lịch sử": ["History", "履歴", "내역", "历史", "ประวัติ"],
  "Đơn nháp": ["Drafts", "下書き", "임시 저장", "草稿", "ฉบับร่าง"],
  "Không có đơn nào đang đến": ["No orders on the way", "配達中の注文はありません", "배달 중인 주문이 없어요", "暂无配送中的订单", "ไม่มีคำสั่งซื้อที่กำลังมา"],
  "Đặt một món ngon để xem tài xế chạy tới Nhà mình nhé!": ["Order something tasty and watch the rider head to My Home!", "おいしい料理を注文して、配達員がわが家へ向かう様子を見てみよう！", "맛있는 메뉴를 주문하고 라이더가 우리 집으로 오는 걸 지켜보세요!", "点一道美食，看骑手奔向我家吧！", "สั่งเมนูอร่อยแล้วดูไรเดอร์วิ่งมาที่บ้านเรากัน!"],
  "Đặt món ngay": ["Order now", "今すぐ注文", "지금 주문하기", "立即点餐", "สั่งเลย"],
  "Chưa có lịch sử": ["No history yet", "履歴はまだありません", "아직 내역이 없어요", "暂无历史记录", "ยังไม่มีประวัติ"],
  "Các đơn đã giao thành công sẽ được lưu ở đây.": ["Delivered orders will be saved here.", "配達完了した注文はここに保存されます。", "배달 완료된 주문이 여기에 저장돼요.", "已送达的订单会保存在这里。", "คำสั่งซื้อที่จัดส่งสำเร็จจะถูกเก็บไว้ที่นี่"],
  "Đã mua {q} phần • Lần gần nhất {t}": ["Bought {q} • Last {t}", "{q}点購入 • 最終{t}", "{q}개 구매 • 최근 {t}", "已购{q}份 • 最近{t}", "ซื้อแล้ว {q} ที่ • ล่าสุด {t}"],
  "Đã chi (ảo)": ["Spent (virtual)", "支払額（仮想）", "사용 금액 (가상)", "已花费（虚拟）", "ใช้ไป (เสมือน)"],
  "Mua lại": ["Buy again", "もう一度買う", "다시 구매", "再次购买", "ซื้ออีกครั้ง"],
  "Chưa có deal nào": ["No deals yet", "購入済みの商品はまだありません", "아직 구매한 딜이 없어요", "暂无已购商品", "ยังไม่มีดีล"],
  "Món bạn đã nhận sẽ hiện ở đây để mua lại thật nhanh.": ["Dishes you've received will show up here for quick reordering.", "受け取った料理がここに表示され、すぐに再注文できます。", "받은 메뉴가 여기에 표시되어 빠르게 다시 주문할 수 있어요.", "你收到的菜品会显示在这里，方便快速回购。", "เมนูที่คุณได้รับจะแสดงที่นี่ เพื่อสั่งซ้ำได้อย่างรวดเร็ว"],
  "Xóa": ["Delete", "削除", "삭제", "删除", "ลบ"],
  "Tiếp tục thanh toán": ["Continue to checkout", "支払いを続ける", "결제 계속하기", "继续结算", "ชำระเงินต่อ"],
  "Không có đơn nháp": ["No drafts", "下書きはありません", "임시 저장된 주문이 없어요", "暂无草稿", "ไม่มีฉบับร่าง"],
  "Khi bạn vào trang Thanh toán mà chưa đặt hàng, đơn sẽ được lưu nháp ở đây.": ["If you open Checkout without placing the order, it's saved here as a draft.", "お支払い画面を開いて注文しなかった場合、ここに下書きとして保存されます。", "결제 화면에서 주문하지 않고 나가면 여기에 임시 저장돼요.", "进入结算页但未下单时，订单会以草稿形式保存在这里。", "หากเข้าหน้าชำระเงินแต่ยังไม่สั่งซื้อ คำสั่งซื้อจะถูกบันทึกเป็นฉบับร่างไว้ที่นี่"],
  "Theo dõi đơn hàng": ["Track order", "注文の追跡", "주문 추적", "订单跟踪", "ติดตามคำสั่งซื้อ"],
  "Chờ xác nhận": ["Awaiting confirmation", "確認待ち", "확인 대기", "待确认", "รอยืนยัน"],
  "Quán 1277 đang xác nhận đơn của bạn": ["1277 Restaurant is confirming your order", "1277食堂が注文を確認しています", "1277 식당이 주문을 확인하고 있어요", "1277餐厅正在确认你的订单", "ร้าน 1277 กำลังยืนยันคำสั่งซื้อของคุณ"],
  "Chờ lấy hàng": ["Awaiting pickup", "集荷待ち", "픽업 대기", "待取餐", "รอรับอาหาร"],
  "Bếp đang nấu, tài xế đang tới quán lấy món": ["The kitchen is cooking, the rider is heading to pick it up", "調理中です。配達員がお店へ向かっています", "주방에서 조리 중이고 라이더가 픽업하러 가고 있어요", "后厨正在烹饪，骑手正赶去取餐", "ครัวกำลังปรุง ไรเดอร์กำลังไปรับอาหารที่ร้าน"],
  "Chờ giao hàng": ["Out for delivery", "配達中", "배달 중", "配送中", "กำลังจัดส่ง"],
  "Tài xế đang chạy tới Nhà mình": ["The rider is on the way to My Home", "配達員がわが家へ向かっています", "라이더가 우리 집으로 오고 있어요", "骑手正在赶往我家", "ไรเดอร์กำลังมาที่บ้านเรา"],
  "Đã giao hàng thành công": ["Delivered successfully", "配達完了", "배달 완료", "已成功送达", "จัดส่งสำเร็จ"],
  "Chúc bạn ngon miệng! 😋": ["Enjoy your meal! 😋", "どうぞ召し上がれ！😋", "맛있게 드세요! 😋", "祝你用餐愉快！😋", "ทานให้อร่อยนะ! 😋"],
  "Đã giao lúc {t}": ["Delivered at {t}", "{t}に配達完了", "{t}에 배달 완료", "送达时间 {t}", "จัดส่งเมื่อ {t}"],
  "Thời gian giao tới nhà còn": ["Time until delivery", "お届けまで残り", "도착까지 남은 시간", "距离送达还有", "เวลาที่เหลือก่อนถึงบ้าน"],
  "Sao chép mã đơn": ["Copy order code", "注文番号をコピー", "주문 번호 복사", "复制订单号", "คัดลอกรหัสคำสั่งซื้อ"],
  "Bản đồ đường đi của tài xế": ["Rider's route map", "配達員のルートマップ", "라이더 경로 지도", "骑手路线地图", "แผนที่เส้นทางไรเดอร์"],
  "Quán 1277": ["1277 Restaurant", "1277食堂", "1277 식당", "1277餐厅", "ร้าน 1277"],
  "Tài xế": ["Rider", "配達員", "라이더", "骑手", "ไรเดอร์"],
  "Chi tiết đơn ({n} món)": ["Order details ({n} items)", "注文内容（{n}品）", "주문 상세 ({n}개)", "订单详情（{n}道）", "รายละเอียดคำสั่งซื้อ ({n} รายการ)"],
  "Địa chỉ": ["Address", "住所", "주소", "地址", "ที่อยู่"],
  "Đặt lúc": ["Ordered at", "注文日時", "주문 시간", "下单时间", "สั่งเมื่อ"]
});

/* ---------- Từ điển (4/4) ---------- */
Object.assign(TR, {
  "Sao chép đơn hàng": ["Copy order", "注文をコピー", "주문 복사", "复制订单", "คัดลอกคำสั่งซื้อ"],
  "Đặt lại": ["Reorder", "再注文", "다시 주문", "再来一单", "สั่งอีกครั้ง"],
  "Quán đang xác nhận đơn…": ["Restaurant is confirming…", "お店が確認中…", "가게에서 확인 중…", "商家确认中…", "ร้านกำลังยืนยัน…"],
  "Đang nấu – tài xế chờ lấy món": ["Cooking – rider waiting for pickup", "調理中 – 配達員が受け取り待ち", "조리 중 – 라이더 픽업 대기", "烹饪中 – 骑手等待取餐", "กำลังปรุง – ไรเดอร์รอรับอาหาร"],
  "Đang giao • còn {t}": ["Delivering • {t} left", "配達中 • 残り{t}", "배달 중 • {t} 남음", "配送中 • 还剩{t}", "กำลังส่ง • เหลือ {t}"],
  "Đã tới Nhà mình": ["Arrived at My Home", "わが家に到着", "우리 집 도착", "已到达我家", "ถึงบ้านเราแล้ว"],
  "Đơn hàng #{c}": ["Order #{c}", "注文 #{c}", "주문 #{c}", "订单 #{c}", "คำสั่งซื้อ #{c}"],
  "Đơn hàng ảo – chỉ vui, không giao thật 😄": ["Virtual order – just for fun, no real delivery 😄", "仮想の注文 – 楽しむだけで実際には届きません 😄", "가상 주문 – 재미로만, 실제 배달은 없어요 😄", "虚拟订单 – 只为好玩，不会真的送达 😄", "คำสั่งซื้อเสมือน – เพื่อความสนุก ไม่มีการส่งจริง 😄"],
  "Sông 1277": ["1277 River", "1277川", "1277강", "1277河", "แม่น้ำ 1277"],
  "Mã đơn #{c}": ["Order #{c}", "注文番号 #{c}", "주문 번호 #{c}", "订单号 #{c}", "รหัสคำสั่งซื้อ #{c}"],
  "Đóng": ["Close", "閉じる", "닫기", "关闭", "ปิด"],
  "Đã hiểu": ["Got it", "わかりました", "알겠어요", "知道了", "เข้าใจแล้ว"],
  "Thoát": ["Close", "閉じる", "닫기", "退出", "ออก"],
  "Hôm nay ăn gì?": ["What to eat today?", "今日は何を食べる？", "오늘 뭐 먹지?", "今天吃什么？", "วันนี้กินอะไรดี?"],
  "Chọn lại": ["Pick again", "もう一度", "다시 고르기", "重新挑选", "สุ่มใหม่"],
  "Xem món": ["View dish", "料理を見る", "메뉴 보기", "查看菜品", "ดูเมนู"],
  "Quét mã bằng camera để mở trang": ["Scan with your camera to open the page", "カメラでスキャンしてページを開く", "카메라로 스캔해서 페이지 열기", "用相机扫码打开页面", "สแกนด้วยกล้องเพื่อเปิดหน้าเว็บ"],
  "Không tạo được mã QR": ["Couldn't create the QR code", "QRコードを作成できませんでした", "QR 코드를 만들 수 없어요", "无法生成二维码", "สร้างคิวอาร์โค้ดไม่ได้"],
  "Đặt Đồ Ăn Ảo": ["Virtual Food Ordering", "バーチャル料理注文", "가상 음식 주문", "虚拟点餐", "สั่งอาหารเสมือน"],
  "Đặt đồ ăn ảo cho vui, không lo gì cả!": ["Order virtual food for fun, zero worries!", "楽しくバーチャル注文、心配ゼロ！", "재미로 하는 가상 음식 주문, 걱정은 제로!", "虚拟点餐图个乐，毫无负担！", "สั่งอาหารเสมือนเพื่อความสนุก ไม่ต้องกังวลอะไร!"],
  "Đã sao chép link – dán để chia sẻ nhé!": ["Link copied – paste it to share!", "リンクをコピーしました – 貼り付けてシェアしてね！", "링크를 복사했어요 – 붙여넣어 공유하세요!", "链接已复制 – 粘贴即可分享！", "คัดลอกลิงก์แล้ว – วางเพื่อแชร์ได้เลย!"],
  "Không chia sẻ được trên trình duyệt này": ["Sharing isn't available in this browser", "このブラウザではシェアできません", "이 브라우저에서는 공유할 수 없어요", "此浏览器无法分享", "เบราว์เซอร์นี้แชร์ไม่ได้"],
  "Đã tải ảnh đơn hàng & sao chép nội dung": ["Order image downloaded & text copied", "注文画像を保存し、内容をコピーしました", "주문 이미지를 저장하고 내용을 복사했어요", "已下载订单图片并复制内容", "ดาวน์โหลดรูปคำสั่งซื้อและคัดลอกข้อความแล้ว"],
  "Giao hàng thành công": ["Delivered", "配達完了", "배달 완료", "送达成功", "จัดส่งสำเร็จ"],
  "Món ăn": ["Dish", "料理", "메뉴", "菜品", "อาหาร"],
  "Đơn #{c}: {n} đã giao thành công tới Nhà mình. Chúc bạn ngon miệng! 😋": ["Order #{c}: {n} has been delivered to My Home. Enjoy your meal! 😋", "注文 #{c}：{n}がわが家に届きました。どうぞ召し上がれ！😋", "주문 #{c}: {n} — 우리 집으로 배달 완료! 맛있게 드세요! 😋", "订单 #{c}：{n}已成功送达我家。祝你用餐愉快！😋", "คำสั่งซื้อ #{c}: {n} จัดส่งถึงบ้านเราเรียบร้อยแล้ว ทานให้อร่อยนะ! 😋"],
  "Đơn hàng của bạn đã giao thành công tới Nhà mình. Chúc bạn ngon miệng! 😋": ["Your order has been delivered to My Home. Enjoy your meal! 😋", "ご注文がわが家に届きました。どうぞ召し上がれ！😋", "주문하신 메뉴가 우리 집에 배달되었어요. 맛있게 드세요! 😋", "你的订单已成功送达我家。祝你用餐愉快！😋", "คำสั่งซื้อของคุณจัดส่งถึงบ้านเราเรียบร้อยแล้ว ทานให้อร่อยนะ! 😋"],
  "Trang web giả lập đặt đồ ăn trực tuyến: xem món, chọn món, tạo đơn hàng cho vui. Không giao hàng thật, không trả tiền thật.": ["A simulated online food-ordering site: browse, pick dishes and place orders for fun. No real delivery, no real payment.", "オンライン料理注文のシミュレーター：料理を見て、選んで、楽しく注文。実際の配達・支払いはありません。", "온라인 음식 주문 시뮬레이터: 메뉴를 구경하고 골라 재미로 주문해 보세요. 실제 배달·결제는 없어요.", "模拟在线点餐网站：浏览、挑选菜品并下单，只为好玩。不真实配送，不真实付款。", "เว็บจำลองการสั่งอาหารออนไลน์: ดูเมนู เลือกเมนู และสั่งซื้อเพื่อความสนุก ไม่มีการจัดส่งจริง ไม่มีการจ่ายเงินจริง"],
  "Đã chuyển sang {n}": ["Switched to {n}", "{n}に切り替えました", "언어 변경: {n}", "已切换为{n}", "เปลี่ยนเป็น{n}แล้ว"],
  "Đã đổi tiền tệ sang {n}": ["Currency changed to {n}", "通貨を{n}に変更しました", "통화 변경: {n}", "货币已切换为{n}", "เปลี่ยนสกุลเงินเป็น {n} แล้ว"],
  "Đã bật thông báo giao hàng": ["Delivery notifications on", "配達通知をオンにしました", "배달 알림을 켰어요", "已开启送达通知", "เปิดการแจ้งเตือนการจัดส่งแล้ว"],
  "Thông báo đang bị chặn trong cài đặt trình duyệt": ["Notifications are blocked in your browser settings", "ブラウザの設定で通知がブロックされています", "브라우저 설정에서 알림이 차단되어 있어요", "通知已在浏览器设置中被阻止", "การแจ้งเตือนถูกบล็อกในการตั้งค่าเบราว์เซอร์"],
  "Đã thêm {n} vào giỏ hàng": ["Added {n} to cart", "{n}をカートに追加しました", "장바구니에 담았어요: {n}", "已将{n}加入购物车", "เพิ่ม {n} ลงตะกร้าแล้ว"],
  "Đã thêm {q} phần {n} vào giỏ hàng": ["Added {q} × {n} to cart", "{n}を{q}点カートに追加しました", "장바구니에 담았어요: {n} {q}개", "已将{q}份{n}加入购物车", "เพิ่ม {n} {q} ที่ลงตะกร้าแล้ว"],
  "Xóa món khỏi giỏ hàng?": ["Remove this item from your cart?", "カートから削除しますか？", "장바구니에서 삭제할까요?", "要从购物车中删除吗？", "ลบเมนูนี้ออกจากตะกร้าไหม?"],
  "Hủy": ["Cancel", "キャンセル", "취소", "取消", "ยกเลิก"],
  "Đã xóa món khỏi giỏ hàng": ["Item removed from cart", "カートから削除しました", "장바구니에서 삭제했어요", "已从购物车删除", "ลบออกจากตะกร้าแล้ว"],
  "Bạn vẫn chưa chọn món ăn nào để mua": ["You haven't selected any dishes to buy", "購入する料理がまだ選ばれていません", "구매할 메뉴를 아직 선택하지 않았어요", "你还没有选择要购买的菜品", "คุณยังไม่ได้เลือกเมนูที่จะซื้อ"],
  "Nhấn vào ô vuông bên cạnh món, hoặc chọn “Tất cả”.": ["Tap the box next to an item, or choose “All”.", "料理の横のチェックボックスをタップするか、「すべて」を選んでください。", "메뉴 옆의 네모 칸을 누르거나 “전체”를 선택하세요.", "点击菜品旁的方框，或选择“全选”。", "แตะช่องสี่เหลี่ยมข้างเมนู หรือเลือก “ทั้งหมด”"],
  "Đã xóa đơn nháp": ["Draft deleted", "下書きを削除しました", "임시 저장을 삭제했어요", "已删除草稿", "ลบฉบับร่างแล้ว"],
  "Xóa toàn bộ lịch sử xem?": ["Clear all viewing history?", "閲覧履歴をすべて消去しますか？", "본 기록을 모두 지울까요?", "要清除全部浏览记录吗？", "ล้างประวัติการดูทั้งหมดไหม?"],
  "Danh sách “Xem gần đây” sẽ trống.": ["The “Recently viewed” list will be emptied.", "「最近見た料理」が空になります。", "“최근 본 메뉴” 목록이 비워져요.", "“最近浏览”列表将被清空。", "รายการ “ดูล่าสุด” จะว่างเปล่า"],
  "Đã xóa lịch sử xem": ["Viewing history cleared", "閲覧履歴を消去しました", "본 기록을 지웠어요", "已清除浏览记录", "ล้างประวัติการดูแล้ว"],
  "Đã sao chép mã đơn #{c}": ["Copied order code #{c}", "注文番号 #{c} をコピーしました", "주문 번호 #{c} 복사 완료", "已复制订单号 #{c}", "คัดลอกรหัสคำสั่งซื้อ #{c} แล้ว"],
  "Không sao chép được": ["Couldn't copy", "コピーできませんでした", "복사할 수 없어요", "复制失败", "คัดลอกไม่ได้"],
  "Đã sao chép đơn hàng": ["Order copied", "注文をコピーしました", "주문을 복사했어요", "已复制订单", "คัดลอกคำสั่งซื้อแล้ว"],
  "Đã sao chép link trang": ["Page link copied", "ページのリンクをコピーしました", "페이지 링크를 복사했어요", "已复制页面链接", "คัดลอกลิงก์หน้าเว็บแล้ว"],
  "Đơn #{c} đã giao thành công!": ["Order #{c} delivered!", "注文 #{c} が届きました！", "주문 #{c} 배달 완료!", "订单 #{c} 已送达！", "คำสั่งซื้อ #{c} จัดส่งสำเร็จ!"],
  "Đã có mạng trở lại": ["Back online", "オンラインに戻りました", "다시 온라인이에요", "网络已恢复", "กลับมาออนไลน์แล้ว"],
  "Đang ngoại tuyến – mọi chức năng vẫn chạy bình thường": ["You're offline – everything still works", "オフラインです – すべての機能は通常どおり使えます", "오프라인이에요 – 모든 기능은 그대로 작동해요", "当前离线 – 所有功能仍可正常使用", "ออฟไลน์อยู่ – ทุกฟังก์ชันยังทำงานตามปกติ"],
  "Trang web giả lập đặt đồ ăn trực tuyến, nơi bạn tự do xem món, chọn món và tạo đơn hàng theo ý thích. <strong>Hoàn toàn không có giao hàng thật, không có trả tiền thật, không phát sinh chi phí hay nghĩa vụ nào.</strong> Được xây dựng riêng để <strong>thỏa mãn nhu cầu tinh thần:</strong> giải tỏa cơn thèm, thỏa thích xem món ngon, tưởng tượng thưởng thức hay đơn giản chỉ có vài phút trải nghiệm vui vẻ, thoải mái và hoàn toàn không có gánh nặng nào.": [
    "A simulated online food-ordering site where you can freely browse, pick dishes and place orders however you like. <strong>There is absolutely no real delivery, no real payment, and no cost or obligation of any kind.</strong> Built especially to <strong>feed the soul:</strong> ease your cravings, enjoy looking at delicious food, imagine tasting it, or simply spend a few fun, relaxing minutes completely free of any burden.",
    "自由に料理を見て、選んで、好きなように注文できるオンライン料理注文のシミュレーターです。<strong>実際の配達も支払いも一切なく、費用や義務も発生しません。</strong><strong>心を満たすため</strong>に作られました：食欲を紛らわせたり、おいしそうな料理を眺めたり、味わう想像をしたり、ただ数分間、気軽に楽しく、何の負担もなく過ごせます。",
    "자유롭게 메뉴를 구경하고 골라 마음대로 주문해 볼 수 있는 온라인 음식 주문 시뮬레이터예요. <strong>실제 배달도, 실제 결제도 전혀 없고 어떤 비용이나 의무도 생기지 않아요.</strong> <strong>마음의 허기를 채우기 위해</strong> 만들었어요: 먹고 싶은 마음을 달래고, 맛있는 음식을 실컷 구경하고, 맛보는 상상을 하거나, 그저 몇 분 동안 아무 부담 없이 즐겁고 편안하게 즐겨 보세요.",
    "一个模拟在线点餐网站，你可以随心浏览、挑选菜品并按喜好下单。<strong>完全没有真实配送，没有真实付款，不产生任何费用或义务。</strong>专为<strong>满足精神需求</strong>而打造：解解馋、尽情欣赏美食、想象品尝的滋味，或只是享受几分钟轻松愉快、毫无负担的体验。",
    "เว็บจำลองการสั่งอาหารออนไลน์ ที่คุณดูเมนู เลือกเมนู และสั่งซื้อได้ตามใจชอบ <strong>ไม่มีการจัดส่งจริง ไม่มีการจ่ายเงินจริง และไม่มีค่าใช้จ่ายหรือข้อผูกมัดใด ๆ เลย</strong> สร้างขึ้นเพื่อ<strong>เติมเต็มความสุขทางใจ:</strong> คลายความอยาก ดูอาหารอร่อยให้หนำใจ จินตนาการว่าได้ลิ้มรส หรือแค่ใช้เวลาไม่กี่นาทีอย่างสนุก สบาย ๆ โดยไม่มีภาระใด ๆ"
  ]
});

/* ---------- Tên món, mô tả, gia vị & ăn kèm: [English, 日本語, 한국어, 中文, ภาษาไทย] ---------- */
Object.assign(DISH_TR, {
  1: { n: ["Beef Phở", "牛肉のフォー", "소고기 쌀국수", "牛肉河粉", "เฝอเนื้อ"],
       d: ["Bone broth simmered with cinnamon and star anise, soft rice noodles and tender, sweet beef.", "シナモンと八角が香る骨スープに、やわらかなフォーと甘くやわらかい牛肉。", "계피와 팔각 향이 나는 사골 육수에 부드러운 쌀국수와 연한 소고기.", "肉桂八角熬制的骨汤，配软滑河粉和鲜嫩牛肉。", "น้ำซุปกระดูกเคี่ยวหอมอบเชยและโป๊ยกั๊ก เส้นเฝอนุ่มกับเนื้อวัวนุ่มหวาน"] },
  2: { n: ["Chicken Phở", "鶏肉のフォー", "닭고기 쌀국수", "鸡肉河粉", "เฝอไก่"],
       d: ["Light, sweet chicken broth with chewy shredded chicken and fresh scallions.", "あっさり甘い鶏スープに、歯ごたえのある裂いた鶏肉と新鮮なねぎ。", "맑고 달큰한 닭 육수에 쫄깃한 닭고기와 신선한 쪽파.", "清甜鸡汤，配嚼劲十足的手撕鸡和新鲜葱花。", "น้ำซุปไก่ใสหวาน ไก่ฉีกหนึบหอม โรยต้นหอมสด"] },
  3: { n: ["Bánh mì with pork", "豚肉のバインミー", "고기 반미", "越南猪肉法包", "บั๋นหมี่หมู"],
       d: ["Crispy baguette filled with savory pork, rich pâté and fresh herbs.", "パリパリのパンに、旨みたっぷりの豚肉、濃厚なパテと香草。", "바삭한 바게트에 짭조름한 고기, 고소한 파테와 향긋한 채소.", "外皮酥脆，夹入浓香猪肉、醇厚肉酱和香草。", "ขนมปังกรอบ ไส้หมูรสเข้มข้น ปาเต้มัน ๆ และผักหอม"] },
  4: { n: ["Shrimp & pork spring rolls", "エビと豚肉の生春巻き", "새우 돼지고기 월남쌈", "鲜虾猪肉春卷", "ปอเปี๊ยะสดกุ้งหมู"],
       d: ["Rice paper rolled with shrimp, boiled pork, vermicelli and fresh greens.", "ライスペーパーでエビ、ゆで豚、ブンと新鮮な野菜を巻きました。", "라이스페이퍼에 새우, 삶은 돼지고기, 쌀국수와 신선한 채소를 말았어요.", "米纸卷入鲜虾、白切猪肉、米线和新鲜蔬菜。", "แผ่นแป้งข้าวม้วนกุ้ง หมูต้ม เส้นหมี่ และผักสด"] },
  5: { n: ["Fried spring rolls", "揚げ春巻き", "짜조 (튀김 춘권)", "越南炸春卷", "ปอเปี๊ยะทอด"],
       d: ["Golden crispy wrappers filled with savory pork, glass noodles and wood ear mushrooms.", "黄金色のパリパリの皮に、豚肉、春雨、きくらげの旨み。", "노릇하고 바삭한 피 속에 고기, 당면, 목이버섯이 가득.", "金黄酥脆的外皮，包裹猪肉、粉丝和木耳。", "แป้งทอดสีทองกรอบ ไส้หมู วุ้นเส้น และเห็ดหูหนู"] },
  6: { n: ["Bún chả", "ブンチャー", "분짜", "烤肉米线", "บุ๋นจ่า"],
       d: ["Fragrant charcoal-grilled pork with sweet and sour fish sauce dip.", "炭火で香ばしく焼いた豚肉を甘酸っぱいヌックマムにつけて。", "숯불에 구운 향긋한 고기를 새콤달콤한 느억맘 소스에 찍어 먹어요.", "炭火烤肉香气扑鼻，蘸酸甜鱼露食用。", "หมูย่างเตาถ่านหอมฉุย จิ้มน้ำปลาเปรี้ยวหวาน"] },
  7: { n: ["Huế spicy beef noodles", "ブンボーフエ", "분보후에", "顺化牛肉米线", "บุ๋นบ่อเว้"],
       d: ["Rich lemongrass and shrimp-paste broth, thick round noodles, with Huế's signature heat.", "レモングラスとエビ味噌が効いた濃厚スープに太麺、フエ名物の辛さ。", "레몬그라스와 새우젓 향이 진한 육수, 굵은 면, 후에 특유의 매운맛.", "香茅虾酱浓汤，粗米线，带着顺化特有的香辣。", "น้ำซุปเข้มข้นตะไคร้และกะปิ เส้นใหญ่ เผ็ดร้อนแบบเว้"] },
  8: { n: ["Crab noodle soup", "ブンリエウ", "분리에우", "蟹汤米线", "บุ๋นเรียว"],
       d: ["Rich crab paste, mildly tangy tomatoes and a vivid red broth.", "濃厚なカニのすり身、ほどよい酸味のトマト、真っ赤なスープ。", "고소한 게살 완자, 은은하게 새콤한 토마토, 붉은 국물.", "浓郁蟹膏、微酸番茄，汤色红亮。", "มันปูเข้มข้น มะเขือเทศเปรี้ยวอ่อน ๆ น้ำซุปสีแดงสวย"] },
  9: { n: ["Fermented fish noodle soup", "ブンマム", "분맘", "鱼露米线", "บุ๋นหมั่ม"],
       d: ["Bold, aromatic fermented-fish broth, rich in Mekong Delta style.", "発酵魚の香り高いスープ、メコンデルタ風の濃厚な味。", "발효 생선 향이 진한 육수, 메콩 델타 스타일의 깊은 맛.", "鱼酱汤底香气浓郁，地道的湄公河三角洲风味。", "น้ำซุปปลาหมักหอมเข้มข้น รสจัดแบบภาคตะวันตกเฉียงใต้"] },
  10: { n: ["Fish noodle soup", "魚のブン", "생선 쌀국수", "鱼米线", "บุ๋นปลา"],
       d: ["Fragrant fried fish cakes in a light, sweet broth, served with fresh greens.", "香ばしい揚げ魚のすり身に、あっさり甘いスープと新鮮な野菜。", "향긋한 어묵 튀김과 맑고 달큰한 국물, 신선한 채소와 함께.", "香煎鱼饼配清甜汤底，佐以新鲜蔬菜。", "ทอดมันปลาหอม ๆ ในน้ำซุปใสหวาน ทานกับผักสด"] },
  11: { n: ["Grilled pork vermicelli", "焼き豚のせブン", "숯불돼지고기 분", "烤肉拌米线", "บุ๋นหมูย่าง"],
       d: ["Fragrant lemongrass grilled pork on fresh vermicelli with greens and sweet & sour fish sauce.", "レモングラス香る焼き豚を生のブンにのせ、生野菜と甘酸っぱいヌックマムをかけて。", "레몬그라스 향 숯불돼지고기를 쌀국수 면 위에 올리고 생채소와 새콤달콤한 느억맘을 곁들여요.", "香茅烤猪肉铺在鲜米线上，配生菜，淋上酸甜鱼露。", "หมูย่างตะไคร้หอม ๆ บนเส้นขนมจีนสด พร้อมผักสดและน้ำปลาเปรี้ยวหวาน"] },
  12: { n: ["Vermicelli with fried tofu & shrimp paste", "揚げ豆腐とブンのマムトム添え", "두부튀김 분과 새우젓 소스", "炸豆腐虾酱米线", "บุ๋นเต้าหู้ทอดจิ้มกะปิ"],
       d: ["Golden crispy fried tofu and pressed vermicelli, dipped in pungent shrimp paste whisked with lime, Hanoi style.", "黄金色に揚げた豆腐と板状のブンを、ライムを効かせたマムトムにつけて。ハノイの味。", "노릇하게 튀긴 두부와 판 쌀국수를 라임을 넣은 새우젓 소스에 찍어 먹는 하노이 스타일.", "金黄酥脆的炸豆腐配块状米线，蘸加了青柠的虾酱，地道河内风味。", "เต้าหู้ทอดสีทองกรอบ เส้นขนมจีนแผ่น จิ้มกะปิคั้นมะนาวหอมฉุนแบบฮานอย"] },
  13: { n: ["Broken rice with grilled pork", "コムタム（砕き米ご飯）", "껌땀 (부서진 쌀밥)", "越南碎米饭", "ข้าวหักหมูย่าง"],
       d: ["Fragrant broken rice with caramelized honey-grilled pork chop, scallion oil and fish sauce.", "香り高い砕き米に、はちみつで香ばしく焼いた骨付き豚肉とねぎ油、ヌックマムを添えて。", "향긋한 부서진 쌀밥에 꿀로 구운 갈비, 파기름, 느억맘을 곁들여요.", "香软碎米饭配蜂蜜烤排骨，淋上葱油，蘸鱼露。", "ข้าวหักหอมนุ่ม หมูย่างน้ำผึ้งหอมกรุ่น ราดน้ำมันต้นหอม จิ้มน้ำปลา"] },
  14: { n: ["Vietnamese chicken rice", "ベトナム風チキンライス", "베트남식 닭고기 밥", "越南鸡饭", "ข้าวมันไก่เวียดนาม"],
       d: ["Golden rice cooked in chicken broth with tender, sweet chicken and pickled veggies.", "鶏のゆで汁で炊いた黄金色のご飯に、やわらかく甘い鶏肉と酢漬け野菜を添えて。", "닭 육수로 지은 노란 밥에 부드럽고 달큰한 닭고기와 채소 절임을 곁들여요.", "用鸡汤煮成的金黄米饭，配鲜嫩鸡肉和腌菜。", "ข้าวสีทองหุงด้วยน้ำต้มไก่ เนื้อไก่นุ่มหวาน กินคู่กับผักดอง"] },
  15: { n: ["Yangzhou fried rice", "揚州チャーハン", "양저우식 볶음밥", "扬州炒饭", "ข้าวผัดหยางโจว"],
       d: ["Fluffy fried rice with egg, Chinese sausage, shrimp and colorful vegetables.", "卵、腸詰め、エビ、彩り野菜を合わせたパラパラのチャーハン。", "계란, 중국식 소시지, 새우, 알록달록한 채소를 넣은 고슬고슬한 볶음밥.", "粒粒分明的炒饭，配鸡蛋、腊肠、虾仁和彩色蔬菜。", "ข้าวผัดร่วนหอม ใส่ไข่ กุนเชียง กุ้ง และผักหลากสี"] },
  16: { n: ["Mi Quang turmeric noodles", "ミークアン（ターメリック麺）", "미꽝 (강황 국수)", "广南面", "หมี่กว๋าง"],
       d: ["Turmeric-yellow noodles in a little rich broth with shrimp, pork, roasted peanuts and crispy rice crackers.", "ターメリック色の麺に少なめの濃厚スープ、エビと豚肉、ローストピーナッツ、パリパリのライスクラッカー。", "강황으로 노랗게 물든 면에 진한 국물을 자작하게, 새우·돼지고기·볶은 땅콩·바삭한 라이스 크래커를 곁들여요.", "姜黄色的面条配少量浓郁汤汁，加虾、猪肉、烤花生和酥脆米饼。", "เส้นหมี่สีเหลืองขมิ้น น้ำซุปน้อยแต่เข้มข้น กุ้ง หมู ถั่วลิสงคั่ว และข้าวเกรียบกรอบ"] },
  17: { n: ["Hoi An cao lau noodles", "カオラウ（ホイアン麺）", "까오러우 (호이안 국수)", "会安高楼面", "กาวเลาฮอยอัน"],
       d: ["A Hoi An specialty: chewy golden noodles, char siu pork, fresh greens and crispy fried crackers.", "ホイアン名物：コシのある黄色い麺に、チャーシュー、生野菜、カリカリの揚げせんべい。", "호이안 명물: 쫄깃한 노란 면에 차슈, 생채소, 바삭한 튀김 크래커.", "会安特色：筋道的黄面配叉烧、生菜和香脆炸饼。", "อาหารขึ้นชื่อของฮอยอัน เส้นเหนียวนุ่มสีเหลือง หมูแดง ผักสด และข้าวเกรียบทอดกรอบ"] },
  18: { n: ["Hu tieu noodle soup", "フーティウ（米麺スープ）", "후띠우 (쌀국수)", "越南粿条汤", "ก๋วยเตี๋ยวเวียดนาม"],
       d: ["Chewy rice noodles in a light, sweet pork-bone broth with pork and shrimp.", "もちもちの米麺に、あっさり甘い豚骨スープ、豚肉とエビ。", "쫄깃한 쌀국수 면에 맑고 달큰한 돼지뼈 육수, 돼지고기와 새우.", "爽滑粿条配清甜猪骨汤，加猪肉和虾。", "เส้นก๋วยเตี๋ยวเหนียวนุ่ม น้ำซุปกระดูกหมูหวานใส ใส่หมูและกุ้ง"] },
  19: { n: ["Phnom Penh noodle soup", "プノンペン風フーティウ", "프놈펜식 후띠우", "金边粿条", "ก๋วยเตี๋ยวพนมเปญ"],
       d: ["The hearty Phnom Penh version: shrimp, minced pork, liver and quail eggs in a light, sweet broth.", "具だくさんのプノンペン風：エビ、豚ひき肉、レバー、うずらの卵をあっさり甘いスープで。", "푸짐한 프놈펜식: 새우, 다진 돼지고기, 간, 메추리알을 맑고 달큰한 국물에.", "料足的金边版本：鲜虾、肉末、猪肝和鹌鹑蛋，配清甜汤底。", "แบบพนมเปญจัดเต็ม กุ้ง หมูสับ ตับ และไข่นกกระทาในน้ำซุปหวานใส"] },
  20: { n: ["Steamed rice rolls", "バインクオン（蒸しライスロール）", "반꾸온 (찐 쌀전병)", "越南卷粉", "แผ่นแป้งนึ่งม้วนเวียดนาม"],
       d: ["Silky thin steamed rice sheets filled with minced pork and wood ear mushrooms, topped with fried shallots.", "薄くなめらかな蒸しライスシートに豚ひき肉ときくらげを包み、フライドエシャロットをのせて。", "얇고 매끄러운 찐 쌀전병에 다진 고기와 목이버섯을 넣고 튀긴 샬롯을 뿌렸어요.", "薄滑的蒸米皮包入肉末和木耳，撒上油葱酥，蘸鱼露。", "แผ่นแป้งนึ่งบางนุ่ม ไส้หมูสับและเห็ดหูหนู โรยหอมเจียว จิ้มน้ำปลา"] },
  /* ----- Món ăn Nhật Bản ----- */
  21: { n: ["Sushi", "寿司", "스시", "寿司", "ซูชิ"],
       d: ["Fragrant vinegared rice with fresh sliced salmon and tuna, wrapped in crisp nori.", "香り高い酢飯に、新鮮なサーモンとマグロの切り身、パリッとした海苔。", "향긋한 초밥에 신선한 연어와 참치 회, 바삭한 김을 곁들였어요.", "香软醋饭搭配新鲜三文鱼与金枪鱼片，裹上香脆海苔。", "ข้าวปั้นน้ำส้มสายชูหอมนุ่ม กับแซลมอนและทูน่าสดหั่นชิ้น ห่อสาหร่ายกรอบ"] },
  22: { n: ["Ramen", "ラーメン", "라멘", "日式拉面", "ราเมน"],
       d: ["Springy yellow noodles in a rich, slow-simmered bone broth with chashu pork and a soft-boiled egg.", "じっくり煮込んだ濃厚な骨スープに、コシのある黄色い麺、チャーシューと半熟玉子。", "오래 우린 진한 사골 육수에 쫄깃한 면, 차슈와 반숙 계란을 올렸어요.", "慢熬浓郁骨汤，配筋道黄面、叉烧肉和溏心蛋。", "เส้นบะหมี่เหลืองเหนียวนุ่มในน้ำซุปกระดูกเคี่ยวเข้มข้น พร้อมหมูชาชูและไข่ยางมะตูม"] },
  23: { n: ["Tempura", "天ぷら", "덴푸라", "天妇罗", "เทมปุระ"],
       d: ["Shrimp and vegetables in a light, crispy batter, dipped in mildly sweet tentsuyu.", "エビと野菜を軽くサクッと揚げて、ほんのり甘い天つゆで。", "새우와 채소를 가볍고 바삭하게 튀겨 달큰한 덴쓰유에 찍어 먹어요.", "鲜虾和蔬菜裹上薄脆面衣炸至酥脆，蘸清甜天妇罗汁。", "กุ้งและผักชุบแป้งทอดกรอบเบา ๆ จิ้มซอสเท็นสึยุหวานอ่อน ๆ"] },
  24: { n: ["Tonkatsu", "とんかつ", "돈카츠", "日式炸猪排", "ทงคัตสึ"],
       d: ["Panko-crusted pork loin fried golden and crisp, juicy inside, with tonkatsu sauce.", "パン粉をまとった豚ロースを黄金色にサクッと揚げ、中はジューシー。とんかつソースで。", "빵가루를 입힌 돼지 등심을 노릇하고 바삭하게 튀겨 속은 촉촉, 돈카츠 소스를 곁들여요.", "裹上面包糠的猪里脊炸至金黄酥脆，内里多汁，淋上炸猪排酱。", "สันนอกหมูชุบเกล็ดขนมปังทอดสีทองกรอบ ด้านในนุ่มฉ่ำ ราดซอสทงคัตสึ"] },
  25: { n: ["Japanese curry", "カレーライス", "일본식 카레", "日式咖喱饭", "แกงกะหรี่ญี่ปุ่น"],
       d: ["Thick, mildly sweet Japanese curry with potatoes, carrots and meat, served over rice.", "じゃがいも、にんじん、お肉が入ったとろりとまろやかなカレーをご飯と一緒に。", "감자, 당근, 고기가 들어간 걸쭉하고 순한 일본식 카레를 밥과 함께.", "浓稠微甜的日式咖喱，配土豆、胡萝卜和肉块，浇在白米饭上。", "แกงกะหรี่ญี่ปุ่นข้นหวานอ่อน ๆ ใส่มันฝรั่ง แครอท และเนื้อ ทานกับข้าวสวย"] },
  26: { n: ["Yakitori", "焼き鳥", "야키토리", "日式烤鸡串", "ยากิโทริ"],
       d: ["Charcoal-grilled chicken skewers glazed with sweet and savory tare sauce.", "炭火で焼いた鶏の串に、甘辛いタレをたっぷり。", "숯불에 구운 닭꼬치에 달콤짭짤한 타레 소스를 발랐어요.", "炭火烤鸡肉串，刷上咸甜酱汁，香气四溢。", "ไก่เสียบไม้ย่างเตาถ่าน ทาซอสทาเระหวานเค็มหอมกรุ่น"] },
  27: { n: ["Udon", "うどん", "우동", "乌冬面", "อุด้ง"],
       d: ["Thick, chewy udon noodles in a light dashi broth, topped with scallions.", "太くてもちもちのうどんを、あっさりしただしスープで。ねぎを添えて。", "굵고 쫄깃한 우동 면을 담백한 다시 국물에 담고 쪽파를 올렸어요.", "粗壮弹牙的乌冬面，配清淡日式高汤，撒上葱花。", "เส้นอุด้งเส้นใหญ่เหนียวนุ่มในน้ำซุปดาชิรสอ่อน โรยต้นหอม"] },
  28: { n: ["Soba", "そば", "소바", "荞麦面", "โซบะ"],
       d: ["Chilled buckwheat noodles dipped in tsuyu with wasabi and scallions.", "冷たいそばを、わさびとねぎを添えたつゆにつけて。", "시원한 메밀국수를 와사비와 쪽파를 넣은 쓰유에 찍어 먹어요.", "冰凉的荞麦面，蘸上配有山葵和葱花的面汁。", "เส้นโซบะเย็น ๆ จิ้มซอสสึยุกับวาซาบิและต้นหอม"] },
  29: { n: ["Takoyaki", "たこ焼き", "타코야키", "章鱼小丸子", "ทาโกยากิ"],
       d: ["Piping-hot octopus balls drizzled with takoyaki sauce and mayo, sprinkled with seaweed.", "アツアツのたこ焼きに、ソースとマヨネーズ、青のりをかけて。", "뜨끈한 문어 볼에 타코야키 소스와 마요네즈를 뿌리고 파래 가루를 올렸어요.", "热腾腾的章鱼小丸子，淋上章鱼烧酱和蛋黄酱，撒上海苔粉。", "ทาโกยากิร้อน ๆ ราดซอสและมายองเนส โรยผงสาหร่าย"] },
  30: { n: ["Okonomiyaki", "お好み焼き", "오코노미야키", "大阪烧", "โอโคโนมิยากิ"],
       d: ["Savory Japanese pancake with cabbage, pork and seafood, topped with okonomiyaki sauce and bonito flakes.", "キャベツ、豚肉、海鮮を焼き上げ、お好み焼きソースとかつお節をのせて。", "양배추, 고기, 해산물을 넣어 구운 일본식 부침개에 소스와 가쓰오부시를 올렸어요.", "加入卷心菜、猪肉和海鲜的日式煎饼，淋上大阪烧酱，撒上木鱼花。", "แพนเค้กญี่ปุ่นใส่กะหล่ำปลี หมู และอาหารทะเล ราดซอสโอโคโนมิยากิและโรยปลาโอแห้ง"] },
  31: { n: ["Gyudon", "牛丼", "규동", "日式牛肉饭", "กิวด้ง"],
       d: ["Thinly sliced beef simmered with sweet onions, served over a bowl of hot rice.", "薄切り牛肉を甘い玉ねぎと煮込み、温かいご飯にのせて。", "얇게 썬 소고기를 달큰한 양파와 조려 따끈한 밥 위에 올렸어요.", "薄切牛肉与洋葱一起炖煮，鲜甜软嫩，盖在热腾腾的白米饭上。", "เนื้อวัวสไลซ์บางตุ๋นกับหัวหอมใหญ่หวานนุ่ม วางบนข้าวสวยร้อน ๆ"] },
  32: { n: ["Unagi don", "うな丼", "우나기동", "鳗鱼饭", "ข้าวหน้าปลาไหล"],
       d: ["Grilled eel glazed with glossy kabayaki sauce, rich and fragrant, over soft rice.", "つやつやの蒲焼きダレをまとった香ばしいうなぎを、ふっくらご飯にのせて。", "윤기 나는 가바야키 소스를 바른 고소한 장어구이를 찰진 밥 위에 올렸어요.", "刷上亮泽蒲烧酱的烤鳗鱼，香浓肥美，铺在软糯米饭上。", "ปลาไหลย่างทาซอสคาบายากิเงางาม หอมมัน วางบนข้าวสวยนุ่ม ๆ"] },
  33: { n: ["Sukiyaki", "すき焼き", "스키야키", "寿喜烧", "สุกียากี้"],
       d: ["Japanese beef hot pot: thin-sliced beef, tofu, mushrooms and greens in a sweet-savory sauce, dipped in egg.", "薄切り牛肉、豆腐、きのこ、野菜を甘辛い割り下で煮て、溶き卵につけて。", "얇은 소고기, 두부, 버섯, 채소를 달콤짭짤한 소스에 끓여 날계란에 찍어 먹는 일본식 전골.", "日式牛肉火锅：薄切牛肉、豆腐、蘑菇和蔬菜在咸甜酱汁中炖煮，蘸蛋液食用。", "หม้อไฟเนื้อญี่ปุ่น เนื้อสไลซ์ เต้าหู้ เห็ด และผักในซอสหวานเค็ม จิ้มไข่"] },
  34: { n: ["Shabu-shabu", "しゃぶしゃぶ", "샤부샤부", "日式涮涮锅", "ชาบูชาบู"],
       d: ["Thin-sliced beef swished in a light broth, dipped in ponzu or sesame sauce.", "薄切り牛肉をあっさりしただしにくぐらせ、ポン酢やごまだれで。", "얇은 소고기를 맑은 육수에 살짝 데쳐 폰즈나 참깨 소스에 찍어 먹어요.", "薄切牛肉在清汤中轻涮，蘸柚子醋或芝麻酱食用。", "เนื้อสไลซ์บางลวกในน้ำซุปใส จิ้มซอสพอนสึหรือซอสงา"] },
  35: { n: ["Onigiri", "おにぎり", "오니기리", "日式饭团", "โอนิกิริ"],
       d: ["Triangle rice ball filled with salmon, wrapped in crisp, fragrant nori.", "鮭を包んだ三角おにぎりを、香ばしいパリパリの海苔で。", "연어를 넣은 삼각 주먹밥을 바삭하고 향긋한 김으로 감쌌어요.", "三角饭团夹三文鱼馅，裹上香脆海苔。", "ข้าวปั้นสามเหลี่ยมไส้แซลมอน ห่อด้วยสาหร่ายโนริกรอบหอม"] },
  36: { n: ["Oden", "おでん", "오뎅", "关东煮", "โอเด้ง"],
       d: ["Daikon, eggs, fish cakes and tofu slow-simmered in a light, sweet dashi broth.", "大根、卵、練り物、豆腐を、やさしい甘みのだしでじっくり煮込みました。", "무, 계란, 어묵, 두부를 은은하게 달큰한 다시 국물에 오래 끓였어요.", "白萝卜、鸡蛋、鱼饼和豆腐在清甜高汤中慢炖入味。", "หัวไชเท้า ไข่ ลูกชิ้นปลา และเต้าหู้ ตุ๋นนานในน้ำซุปดาชิหวานอ่อน ๆ"] },
  37: { n: ["Karaage", "唐揚げ", "가라아게", "日式炸鸡块", "คาราอาเกะ"],
       d: ["Ginger-garlic marinated chicken, fried crunchy outside and juicy inside.", "生姜とにんにくで下味をつけた鶏肉を、外はカリッと中はジューシーに揚げました。", "생강과 마늘로 재운 닭고기를 겉은 바삭, 속은 촉촉하게 튀겼어요.", "姜蒜腌制的鸡块，外皮酥脆，内里多汁。", "ไก่หมักขิงกระเทียม ทอดกรอบนอกฉ่ำใน"] },
  38: { n: ["Katsudon", "カツ丼", "가츠동", "日式猪排饭", "คัตสึด้ง"],
       d: ["Crispy pork cutlet simmered with egg and onions, served over hot rice.", "サクサクのとんかつを卵と玉ねぎでとじ、温かいご飯にのせて。", "바삭한 돈카츠를 계란과 양파로 덮어 따끈한 밥 위에 올렸어요.", "酥脆炸猪排与鸡蛋、洋葱同煮，盖在热米饭上。", "หมูทอดทงคัตสึต้มกับไข่และหัวหอมใหญ่ วางบนข้าวสวยร้อน ๆ"] },
  39: { n: ["Yakisoba", "焼きそば", "야키소바", "日式炒面", "ยากิโซบะ"],
       d: ["Japanese stir-fried noodles with pork, cabbage, carrots and rich yakisoba sauce.", "豚肉、キャベツ、にんじんを濃厚な焼きそばソースで炒めた麺。", "돼지고기, 양배추, 당근을 진한 야키소바 소스로 볶은 일본식 볶음면.", "日式炒面，加猪肉、卷心菜、胡萝卜，拌入浓郁炒面酱。", "บะหมี่ผัดสไตล์ญี่ปุ่นกับหมู กะหล่ำปลี แครอท และซอสยากิโซบะรสเข้ม"] },
  40: { n: ["Miso soup", "味噌汁", "미소된장국", "味噌汤", "ซุปมิโซะ"],
       d: ["Miso soup made with dashi broth, tofu, wakame seaweed and scallions.", "だしに味噌を溶き、豆腐、わかめ、ねぎを入れました。", "다시 육수에 미소 된장을 풀고 두부, 미역, 쪽파를 넣었어요.", "以日式高汤调入味噌，加豆腐、裙带菜和葱花。", "ซุปมิโซะจากน้ำซุปดาชิ ใส่เต้าหู้ สาหร่ายวากาเมะ และต้นหอม"] }
});
Object.assign(OPT_TR, {
  "Chanh": ["Lime", "ライム", "라임", "青柠", "มะนาว"],
  "Ớt tươi": ["Fresh chili", "生唐辛子", "생고추", "鲜辣椒", "พริกสด"],
  "Tương ớt": ["Chili sauce", "チリソース", "칠리소스", "辣椒酱", "ซอสพริก"],
  "Tương đen": ["Hoisin sauce", "海鮮醤", "해선장", "海鲜酱", "ซอสฮอยซิน"],
  "Giá đỗ": ["Bean sprouts", "もやし", "숙주", "豆芽", "ถั่วงอก"],
  "Húng quế": ["Thai basil", "ホーラパー（バジル）", "타이 바질", "九层塔", "โหระพา"],
  "Ngò gai": ["Sawtooth coriander", "ノコギリコリアンダー", "톱니 고수", "刺芫荽", "ผักชีฝรั่ง"],
  "Hành lá, hành tây": ["Scallions & onion", "ねぎと玉ねぎ", "쪽파·양파", "葱和洋葱", "ต้นหอมและหอมใหญ่"],
  "Tiêu": ["Black pepper", "コショウ", "후추", "胡椒", "พริกไทย"],
  "Nước mắm": ["Fish sauce", "ヌックマム", "느억맘 (피시소스)", "鱼露", "น้ำปลา"],
  "Rau răm": ["Vietnamese coriander", "ラウラム", "베트남 고수", "越南香菜", "ผักแพว"],
  "Hành lá": ["Scallions", "ねぎ", "쪽파", "葱花", "ต้นหอม"],
  "Hành tây": ["Onion", "玉ねぎ", "양파", "洋葱", "หอมใหญ่"],
  "Mayonnaise": ["Mayonnaise", "マヨネーズ", "마요네즈", "蛋黄酱", "มายองเนส"],
  "Nước tương": ["Soy sauce", "醤油", "간장", "酱油", "ซีอิ๊ว"],
  "Dưa leo": ["Cucumber", "きゅうり", "오이", "黄瓜", "แตงกวา"],
  "Đồ chua": ["Pickled veggies", "なますの酢漬け", "채소 절임", "腌萝卜丝", "ผักดอง"],
  "Ngò rí": ["Cilantro", "パクチー", "고수", "香菜", "ผักชี"],
  "Tương đậu phộng": ["Peanut sauce", "ピーナッツソース", "땅콩 소스", "花生酱", "ซอสถั่ว"],
  "Rau sống": ["Fresh greens", "生野菜", "생채소", "生菜拼盘", "ผักสด"],
  "Xà lách": ["Lettuce", "レタス", "상추", "生菜", "ผักกาดหอม"],
  "Hẹ": ["Garlic chives", "ニラ", "부추", "韭菜", "กุยช่าย"],
  "Bún tươi": ["Rice vermicelli", "ブン（米麺）", "쌀국수 면", "鲜米线", "ขนมจีนเส้นสด"],
  "Nước mắm chua ngọt": ["Sweet & sour fish sauce", "甘酸っぱいヌックマム", "새콤달콤 피시소스", "酸甜鱼露", "น้ำปลาเปรี้ยวหวาน"],
  "Rau thơm": ["Fresh herbs", "香草", "향채", "香草", "ผักหอม"],
  "Tỏi": ["Garlic", "ニンニク", "마늘", "大蒜", "กระเทียม"],
  "Sa tế": ["Chili lemongrass oil", "サテ（辣油）", "사떼 (고추기름)", "沙爹辣油", "น้ำมันพริกซาเต๊"],
  "Rau muống bào": ["Shredded water spinach", "空芯菜の千切り", "채 썬 공심채", "空心菜丝", "ผักบุ้งซอย"],
  "Bắp chuối bào": ["Shredded banana blossom", "バナナの花の千切り", "채 썬 바나나꽃", "香蕉花丝", "หัวปลีซอย"],
  "Mắm tôm": ["Shrimp paste", "エビ味噌（マムトム）", "새우젓 소스", "虾酱", "กะปิ"],
  "Mắm nguyên chất": ["Pure fermented fish paste", "純発酵魚醤", "순수 생선 젓갈", "纯鱼酱", "ปลาร้าแท้"],
  "Hành phi": ["Fried shallots", "フライドエシャロット", "튀긴 샬롯", "油葱酥", "หอมเจียว"],
  "Đường": ["Sugar", "砂糖", "설탕", "白糖", "น้ำตาล"],
  "Tía tô": ["Perilla leaves", "赤じそ", "차조기 잎", "紫苏叶", "ใบชิโสะ"],
  "Kinh giới": ["Vietnamese balm", "ナギナタコウジュ", "베트남 향유", "香薷", "สมุนไพรเวียดนาม"],
  "Mỡ hành": ["Scallion oil", "ねぎ油", "파기름", "葱油", "น้ำมันต้นหอม"],
  "Canh": ["Soup", "スープ", "국", "汤", "น้ำซุป"],
  "Tương cà": ["Ketchup", "ケチャップ", "케첩", "番茄酱", "ซอสมะเขือเทศ"],
  "Cà chua": ["Tomato", "トマト", "토마토", "番茄", "มะเขือเทศ"],
  "Ớt xanh": ["Green chili", "青唐辛子", "풋고추", "青辣椒", "พริกเขียว"],
  "Bánh tráng nướng": ["Grilled rice cracker", "焼きライスペーパー", "구운 라이스페이퍼", "烤米饼", "ข้าวเกรียบย่าง"],
  "Đậu phộng rang": ["Roasted peanuts", "ローストピーナッツ", "볶은 땅콩", "烤花生", "ถั่วลิสงคั่ว"],
  "Bánh đa chiên": ["Fried rice crackers", "揚げライスクラッカー", "튀긴 라이스 크래커", "炸米饼", "ข้าวเกรียบทอด"],
  "Rau xà lách": ["Lettuce", "レタス", "상추", "生菜", "ผักกาดหอม"],
  "Tỏi phi": ["Fried garlic", "フライドガーリック", "튀긴 마늘", "炸蒜酥", "กระเทียมเจียว"],
  "Chả lụa": ["Vietnamese pork roll", "ベトナムハム（チャールア）", "베트남 햄 (짜루아)", "越南扎肉", "หมูยอ"],
  /* Món Nhật */
  "Wasabi": ["Wasabi", "わさび", "와사비", "山葵酱", "วาซาบิ"],
  "Nước tương Shoyu": ["Shoyu soy sauce", "醤油", "쇼유 간장", "日式酱油", "โชยุ"],
  "Gừng hồng": ["Pink pickled ginger", "ガリ", "초생강", "寿司姜", "ขิงดองสีชมพู"],
  "Súp miso": ["Miso soup", "味噌汁", "미소된장국", "味噌汤", "ซุปมิโซะ"],
  "Salad rong biển": ["Seaweed salad", "海藻サラダ", "해초 샐러드", "海藻沙拉", "สลัดสาหร่าย"],
  "Trứng hấp Chawanmushi": ["Chawanmushi steamed egg", "茶碗蒸し", "자완무시 (일본식 계란찜)", "茶碗蒸", "ไข่ตุ๋นญี่ปุ่น"],
  "Dầu mè": ["Sesame oil", "ごま油", "참기름", "芝麻油", "น้ำมันงา"],
  "Ớt cay": ["Hot chili", "唐辛子", "매운 고추", "辣椒", "พริกเผ็ด"],
  "Trứng ngâm": ["Marinated egg", "味付け玉子", "간장 계란", "溏心卤蛋", "ไข่ดองซอส"],
  "Thịt heo Chashu": ["Chashu pork", "チャーシュー", "차슈", "叉烧肉", "หมูชาชู"],
  "Rong biển Nori": ["Nori seaweed", "海苔", "김 (노리)", "海苔", "สาหร่ายโนริ"],
  "Muối": ["Salt", "塩", "소금", "盐", "เกลือ"],
  "Nước chấm Tentsuyu": ["Tentsuyu dipping sauce", "天つゆ", "덴쓰유 소스", "天妇罗蘸汁", "ซอสเท็นสึยุ"],
  "Củ cải trắng bào": ["Grated daikon", "大根おろし", "무즙", "萝卜泥", "หัวไชเท้าขูด"],
  "Cơm trắng": ["Steamed rice", "白ご飯", "흰쌀밥", "白米饭", "ข้าวสวย"],
  "Salad rau": ["Green salad", "野菜サラダ", "채소 샐러드", "蔬菜沙拉", "สลัดผัก"],
  "Sốt Tonkatsu": ["Tonkatsu sauce", "とんかつソース", "돈카츠 소스", "炸猪排酱", "ซอสทงคัตสึ"],
  "Mù tạt": ["Mustard", "からし", "겨자", "黄芥末", "มัสตาร์ด"],
  "Bắp cải thái sợi": ["Shredded cabbage", "千切りキャベツ", "채 썬 양배추", "卷心菜丝", "กะหล่ำปลีซอย"],
  "Bột cà ri": ["Curry powder", "カレー粉", "카레 가루", "咖喱粉", "ผงกะหรี่"],
  "Ớt bột": ["Chili powder", "一味唐辛子", "고춧가루", "辣椒粉", "พริกป่น"],
  "Tiêu đen": ["Black pepper", "黒こしょう", "흑후추", "黑胡椒", "พริกไทยดำ"],
  "Sốt cà ri thêm": ["Extra curry sauce", "カレールー追加", "카레 소스 추가", "加咖喱酱", "เพิ่มซอสกะหรี่"],
  "Trứng ốp la": ["Fried egg", "目玉焼き", "계란 프라이", "煎蛋", "ไข่ดาว"],
  "Phô mai": ["Cheese", "チーズ", "치즈", "芝士", "ชีส"],
  "Sốt Tare": ["Tare sauce", "タレ", "타레 소스", "日式烧烤酱", "ซอสทาเระ"],
  "Bột ớt Shichimi": ["Shichimi chili blend", "七味唐辛子", "시치미 (일본 고춧가루)", "七味粉", "ผงพริกชิจิมิ"],
  "Dưa muối": ["Pickles", "漬物", "츠케모노 (절임)", "日式腌菜", "ผักดอง"],
  "Tempura tôm": ["Shrimp tempura", "海老天", "새우튀김", "炸虾天妇罗", "กุ้งเทมปุระ"],
  "Trứng": ["Egg", "卵", "계란", "鸡蛋", "ไข่"],
  "Rong biển": ["Seaweed", "わかめ", "해초", "海藻", "สาหร่าย"],
  "Nước chấm Tsuyu": ["Tsuyu dipping sauce", "つゆ", "쓰유 소스", "日式蘸面汁", "ซอสสึยุ"],
  "Tempura": ["Tempura", "天ぷら", "덴푸라", "天妇罗", "เทมปุระ"],
  "Sốt Takoyaki": ["Takoyaki sauce", "たこ焼きソース", "타코야키 소스", "章鱼烧酱", "ซอสทาโกยากิ"],
  "Mayonnaise Nhật": ["Japanese mayonnaise", "マヨネーズ", "일본식 마요네즈", "日式蛋黄酱", "มายองเนสญี่ปุ่น"],
  "Rong biển bột": ["Aonori seaweed flakes", "青のり", "파래 가루 (아오노리)", "海苔粉", "ผงสาหร่ายอาโอโนริ"],
  "Cá bào Katsuobushi": ["Katsuobushi bonito flakes", "かつお節", "가쓰오부시", "木鱼花", "ปลาโอแห้งขูด"],
  "Sốt Okonomiyaki": ["Okonomiyaki sauce", "お好み焼きソース", "오코노미야키 소스", "大阪烧酱", "ซอสโอโคโนมิยากิ"],
  "Kimchi": ["Kimchi", "キムチ", "김치", "泡菜", "กิมจิ"],
  "Gừng đỏ Beni Shoga": ["Beni shoga red ginger", "紅しょうが", "베니쇼가 (붉은 생강)", "红姜丝", "ขิงดองแดงเบนิโชงะ"],
  "Trứng lòng đào": ["Soft-boiled egg", "温泉卵", "반숙 계란", "溏心蛋", "ไข่ยางมะตูม"],
  "Sốt Kabayaki": ["Kabayaki sauce", "蒲焼きのタレ", "가바야키 소스", "蒲烧酱", "ซอสคาบายากิ"],
  "Bột tiêu Sansho": ["Sansho pepper", "山椒", "산초 가루", "山椒粉", "พริกซันโช"],
  "Súp gan cá lươn": ["Eel liver soup", "肝吸い", "장어 간 국", "鳗鱼肝汤", "ซุปตับปลาไหล"],
  "Trứng hấp": ["Steamed egg custard", "茶碗蒸し", "계란찜", "蒸蛋", "ไข่ตุ๋น"],
  "Sốt Warishita": ["Warishita sauce", "割り下", "와리시타 소스", "寿喜烧酱汁", "ซอสวาริชิตะ"],
  "Đậu phụ": ["Tofu", "豆腐", "두부", "豆腐", "เต้าหู้"],
  "Nấm": ["Mushrooms", "きのこ", "버섯", "蘑菇", "เห็ด"],
  "Rau cải": ["Leafy greens", "青菜", "푸른 채소", "青菜", "ผักใบเขียว"],
  "Nước chấm Ponzu": ["Ponzu dipping sauce", "ポン酢", "폰즈 소스", "柚子醋", "ซอสพอนสึ"],
  "Sốt mè Goma": ["Goma sesame sauce", "ごまだれ", "참깨 소스", "芝麻酱", "ซอสงาโกมะ"],
  "Nấm tổng hợp": ["Mixed mushrooms", "きのこ盛り合わせ", "모둠 버섯", "什锦菌菇", "เห็ดรวม"],
  "Rau nhúng lẩu": ["Hot pot greens", "鍋用野菜", "샤부샤부용 채소", "涮锅蔬菜", "ผักสำหรับลวก"],
  "Mì Udon": ["Udon noodles", "うどん", "우동면", "乌冬面", "เส้นอุด้ง"],
  "Gia vị cơm Furikake": ["Furikake rice seasoning", "ふりかけ", "후리카케", "日式拌饭料", "ผงโรยข้าวฟุริกาเกะ"],
  "Mè rang": ["Toasted sesame", "炒りごま", "볶은 참깨", "炒芝麻", "งาคั่ว"],
  "Trứng cuộn Tamagoyaki": ["Tamagoyaki rolled omelet", "卵焼き", "다마고야키 (계란말이)", "玉子烧", "ไข่ม้วนทามาโกะยากิ"],
  "Mù tạt Karashi": ["Karashi mustard", "からし", "가라시 (일본 겨자)", "日式黄芥末", "มัสตาร์ดคาราชิ"],
  "Củ cải trắng": ["Daikon radish", "大根", "무", "白萝卜", "หัวไชเท้า"],
  "Trứng luộc": ["Boiled egg", "ゆで卵", "삶은 계란", "水煮蛋", "ไข่ต้ม"],
  "Chả cá Nhật": ["Japanese fish cake", "練り物", "일본식 어묵", "日式鱼饼", "ลูกชิ้นปลาญี่ปุ่น"],
  "Salad khoai tây": ["Potato salad", "ポテトサラダ", "감자 샐러드", "土豆沙拉", "สลัดมันฝรั่ง"],
  "Rượu Mirin": ["Mirin", "みりん", "미림", "味醂", "มิริน"],
  "Sốt Yakisoba": ["Yakisoba sauce", "焼きそばソース", "야키소바 소스", "炒面酱", "ซอสยากิโซบะ"],
  "Gừng đỏ": ["Red pickled ginger", "紅しょうが", "붉은 초생강", "红姜", "ขิงดองแดง"],
  "Tương Miso": ["Miso paste", "味噌", "미소 된장", "味噌酱", "มิโซะ"],
  "Nước dùng Dashi": ["Dashi broth", "だし", "다시 육수", "日式高汤", "น้ำซุปดาชิ"],
  "Rong biển Wakame": ["Wakame seaweed", "わかめ", "미역", "裙带菜", "สาหร่ายวากาเมะ"]
});

/* ---------- Từ điển: thanh điều hướng, Tìm kiếm, Tài khoản ---------- */
Object.assign(TR, {
  "Tài khoản": ["Account", "アカウント", "계정", "我的", "บัญชี"],
  "Điều hướng chính": ["Main navigation", "メインナビゲーション", "주요 메뉴", "主导航", "เมนูหลัก"],
  "Nhập tên món, gia vị…": ["Dish name, seasoning…", "料理名・調味料…", "메뉴 이름, 양념…", "输入菜名、调料…", "ชื่อเมนู เครื่องปรุง…"],
  "Gợi ý cho bạn": ["Suggested for you", "おすすめ", "추천 메뉴", "为你推荐", "แนะนำสำหรับคุณ"],
  "Kết quả tìm kiếm": ["Search results", "検索結果", "검색 결과", "搜索结果", "ผลการค้นหา"],
  "Tất cả món": ["All dishes", "すべての料理", "전체 메뉴", "全部菜品", "เมนูทั้งหมด"],
  "Đã giao": ["Delivered", "配達済み", "배달 완료", "已送达", "จัดส่งแล้ว"],
  "Trong giỏ": ["In cart", "カート内", "장바구니", "购物车中", "ในตะกร้า"],
  "Đã xem": ["Viewed", "閲覧済み", "본 메뉴", "已浏览", "ดูแล้ว"],
  "Cài đặt & tiện ích": ["Settings & tools", "設定とツール", "설정 및 도구", "设置与工具", "การตั้งค่าและเครื่องมือ"]
});

/* ---------- Từ điển: đăng nhập bằng Google ---------- */
Object.assign(TR, {
});
/* ---------- Từ điển: Shipper emoji, quốc kỳ, cấp độ, chuỗi ngày, nhiệm vụ, sao lưu ---------- */
Object.assign(TR, {
  /* Tài khoản & dữ liệu */
  "Dữ liệu": ["Data", "データ", "데이터", "数据", "ข้อมูล"],
  "Xóa dữ liệu": ["Delete data", "データを削除", "데이터 삭제", "删除数据", "ลบข้อมูล"],
  "Xóa toàn bộ dữ liệu?": ["Delete all data?", "すべてのデータを削除しますか？", "모든 데이터를 삭제할까요?", "删除全部数据？", "ลบข้อมูลทั้งหมดใช่ไหม?"],

  /* Sao lưu tự động */

  /* Thông báo & hiệu ứng */
  "Shipper {n}": ["Shipper {n}", "Shipper {n}", "Shipper {n}", "Shipper {n}", "Shipper {n}"],
  "Đã nhận {n} Shipper từ các đơn trước": ["Received {n} Shippers from earlier orders", "以前の注文から Shipper を {n} 人獲得しました", "이전 주문에서 Shipper {n}명을 받았어요", "已从之前的订单获得 {n} 位 Shipper", "ได้รับ Shipper {n} ตัวจากคำสั่งซื้อก่อนหน้า"],
  "Nhận thưởng: +{x} XP · +{c} Xu": ["Reward claimed: +{x} XP · +{c} Coins", "報酬獲得: +{x} XP · +{c} コイン", "보상 받음: +{x} XP · +{c} 코인", "已领取奖励：+{x} XP · +{c} 金币", "รับรางวัลแล้ว: +{x} XP · +{c} เหรียญ"],
  "Thành tích mới: {n}": ["New achievement: {n}", "新しい実績: {n}", "새 업적: {n}", "新成就：{n}", "ความสำเร็จใหม่: {n}"],
  "Bộ sưu tập Shipper đã hoàn thành – không cấp lại Shipper cũ": ["Shipper collection complete – old Shippers are never given again", "Shipper コレクション完成 – 獲得済みの Shipper は再配布されません", "Shipper 컬렉션 완성 – 이미 받은 Shipper는 다시 지급하지 않아요", "Shipper 收藏已完成 – 不会重复发放已有的 Shipper", "สะสม Shipper ครบแล้ว – จะไม่ได้รับ Shipper เดิมซ้ำ"],
  "Chuỗi đăng nhập {n} ngày 🔥": ["{n}-day login streak 🔥", "ログイン {n} 日連続 🔥", "{n}일 연속 로그인 🔥", "连续登录 {n} 天 🔥", "เข้าใช้ต่อเนื่อง {n} วัน 🔥"],
  "Chuỗi đơn hàng {n} ngày 🔥": ["{n}-day order streak 🔥", "注文 {n} 日連続 🔥", "{n}일 연속 주문 🔥", "连续下单 {n} 天 🔥", "สั่งต่อเนื่อง {n} วัน 🔥"],
  "Tuyệt vời!": ["Awesome!", "やったね！", "멋져요!", "太棒了！", "เยี่ยมมาก!"],
  "Xu": ["Coins", "コイン", "코인", "金币", "เหรียญ"],
  "Mở khóa Shipper mới!": ["New Shipper unlocked!", "新しい Shipper を解放！", "새 Shipper 잠금 해제!", "解锁新 Shipper！", "ปลดล็อก Shipper ใหม่!"],
  "Xem bộ sưu tập": ["View collection", "コレクションを見る", "컬렉션 보기", "查看收藏", "ดูคอลเลกชัน"],
  "Hoàn thành bộ sưu tập!": ["Collection complete!", "コレクション完成！", "컬렉션 완성!", "收藏完成！", "สะสมครบแล้ว!"],
  "Bạn đã sở hữu toàn bộ {n} Shipper. Từ nay không cấp lại Shipper cũ.": ["You own all {n} Shippers. Old Shippers will not be given again.", "{n} 人の Shipper をすべて獲得しました。今後、獲得済みの Shipper は再配布されません。", "Shipper {n}명을 모두 모았어요. 앞으로 이미 받은 Shipper는 다시 지급하지 않아요.", "你已拥有全部 {n} 位 Shipper。今后不会重复发放已有的 Shipper。", "คุณมี Shipper ครบทั้ง {n} ตัวแล้ว จากนี้จะไม่ได้รับ Shipper เดิมซ้ำ"],
  "Quốc kỳ mới!": ["New flag!", "新しい国旗！", "새 국기!", "新国旗！", "ธงชาติใหม่!"],
  "Xem quốc kỳ": ["View flags", "国旗を見る", "국기 보기", "查看国旗", "ดูธงชาติ"],
  "Lên cấp!": ["Level up!", "レベルアップ！", "레벨 업!", "升级了！", "เลเวลอัป!"],
  "Cấp": ["Level", "レベル", "레벨", "等级", "เลเวล"],
  "Danh hiệu mới": ["New title", "新しい称号", "새 칭호", "新称号", "ฉายาใหม่"],
  "Xem cấp độ": ["View level", "レベルを見る", "레벨 보기", "查看等级", "ดูเลเวล"],
  "{n} ngày liên tiếp!": ["{n} days in a row!", "{n} 日連続！", "{n}일 연속!", "连续 {n} 天！", "ต่อเนื่อง {n} วัน!"],
  "Xem chuỗi ngày": ["View streaks", "連続記録を見る", "연속 기록 보기", "查看连续记录", "ดูสถิติต่อเนื่อง"],

  /* Hồ sơ & thẻ tóm tắt */
  "Bộ sưu tập Shipper": ["Shipper collection", "Shipper コレクション", "Shipper 컬렉션", "Shipper 收藏", "คอลเลกชัน Shipper"],
  "Bộ sưu tập quốc kỳ": ["Flag collection", "国旗コレクション", "국기 컬렉션", "国旗收藏", "คอลเลกชันธงชาติ"],
  "Cấp độ": ["Level", "レベル", "레벨", "等级", "เลเวล"],
  "Cấp {n}": ["Level {n}", "レベル {n}", "레벨 {n}", "{n} 级", "เลเวล {n}"],
  "Chuỗi ngày": ["Streaks", "連続記録", "연속 기록", "连续记录", "สถิติต่อเนื่อง"],
  "{n} ngày": ["{n} days", "{n} 日", "{n}일", "{n} 天", "{n} วัน"],
  "Nhiệm vụ & thành tích": ["Missions & achievements", "ミッションと実績", "미션 & 업적", "任务与成就", "ภารกิจและความสำเร็จ"],
  "Hồ sơ tài khoản": ["Account profile", "アカウントプロフィール", "계정 프로필", "账号资料", "โปรไฟล์บัญชี"],
  "Tổng {n} XP": ["{n} XP total", "合計 {n} XP", "총 {n} XP", "共 {n} XP", "รวม {n} XP"],
  "Shipper hiện tại": ["Current Shipper", "現在の Shipper", "현재 Shipper", "当前 Shipper", "Shipper ปัจจุบัน"],
  "Hoàn thành đơn đầu tiên để nhận Shipper": ["Complete your first order to get a Shipper", "最初の注文を完了して Shipper を獲得しよう", "첫 주문을 완료하고 Shipper를 받으세요", "完成第一笔订单即可获得 Shipper", "ทำคำสั่งซื้อแรกให้สำเร็จเพื่อรับ Shipper"],
  "Shipper": ["Shipper", "Shipper", "Shipper", "Shipper", "Shipper"],
  "Quốc kỳ": ["Flags", "国旗", "국기", "国旗", "ธงชาติ"],
  "{n} nhiệm vụ đã xong – nhận thưởng": ["{n} missions done – claim rewards", "{n} 件のミッション完了 – 報酬を受け取る", "미션 {n}개 완료 – 보상 받기", "已完成 {n} 个任务 – 领取奖励", "ทำภารกิจเสร็จ {n} รายการ – รับรางวัล"],

  /* Bộ sưu tập Shipper */
  "Không tìm thấy Shipper phù hợp": ["No matching Shipper found", "該当する Shipper が見つかりません", "일치하는 Shipper가 없어요", "未找到匹配的 Shipper", "ไม่พบ Shipper ที่ตรงกัน"],
  "Chưa có Shipper": ["No Shipper yet", "Shipper はまだいません", "아직 Shipper가 없어요", "还没有 Shipper", "ยังไม่มี Shipper"],
  "Đã sở hữu": ["Owned", "獲得済み", "보유", "已拥有", "มีแล้ว"],
  "Chưa sở hữu": ["Not owned", "未獲得", "미보유", "未拥有", "ยังไม่มี"],
  "Bộ sưu tập": ["Collection", "コレクション", "컬렉션", "收藏", "คอลเลกชัน"],
  "Chưa có Shipper nào": ["No Shippers yet", "Shipper はまだいません", "아직 Shipper가 없어요", "还没有任何 Shipper", "ยังไม่มี Shipper เลย"],
  "Hoàn thành đơn hàng để mở khóa Shipper ngẫu nhiên.": ["Complete orders to unlock random Shippers.", "注文を完了してランダムな Shipper を解放しよう。", "주문을 완료하면 무작위 Shipper가 잠금 해제돼요.", "完成订单即可随机解锁 Shipper。", "ทำคำสั่งซื้อให้สำเร็จเพื่อปลดล็อก Shipper แบบสุ่ม"],
  "Tìm Shipper…": ["Search Shippers…", "Shipper を検索…", "Shipper 검색…", "搜索 Shipper…", "ค้นหา Shipper…"],
  "Mở khóa lúc {t}": ["Unlocked at {t}", "{t} に解放", "{t}에 잠금 해제", "解锁于 {t}", "ปลดล็อกเมื่อ {t}"],
  "Đơn mở khóa": ["Unlocking order", "解放した注文", "잠금 해제한 주문", "解锁订单", "คำสั่งซื้อที่ปลดล็อก"],
  "Chưa mở khóa – hoàn thành đơn hàng để nhận Shipper ngẫu nhiên.": ["Locked – complete orders to get random Shippers.", "未解放 – 注文を完了してランダムな Shipper を獲得しよう。", "잠김 – 주문을 완료하면 무작위 Shipper를 받아요.", "未解锁 – 完成订单即可随机获得 Shipper。", "ยังไม่ปลดล็อก – ทำคำสั่งซื้อให้สำเร็จเพื่อรับ Shipper แบบสุ่ม"],
  "Hoàn thành bộ sưu tập": ["Complete the collection", "コレクション完成", "컬렉션 완성", "完成收藏", "สะสมให้ครบ"],

  /* Quốc kỳ */
  "Không tìm thấy quốc kỳ phù hợp": ["No matching flag found", "該当する国旗が見つかりません", "일치하는 국기가 없어요", "未找到匹配的国旗", "ไม่พบธงชาติที่ตรงกัน"],
  "quốc kỳ": ["flags", "国旗", "국기", "面国旗", "ธงชาติ"],
  "Quốc kỳ hiện tại": ["Current flag", "現在の国旗", "현재 국기", "当前国旗", "ธงชาติปัจจุบัน"],
  "Đã sưu tầm đủ quốc kỳ!": ["All flags collected!", "国旗をすべて集めました！", "국기를 모두 모았어요!", "已集齐所有国旗！", "สะสมธงชาติครบแล้ว!"],
  "Chưa có quốc kỳ nào": ["No flags yet", "国旗はまだありません", "아직 국기가 없어요", "还没有任何国旗", "ยังไม่มีธงชาติเลย"],
  "Tìm quốc gia, món ăn…": ["Search countries, dishes…", "国・料理を検索…", "국가, 음식 검색…", "搜索国家、美食…", "ค้นหาประเทศ อาหาร…"],
  "Đã mở khóa": ["Unlocked", "解放済み", "잠금 해제됨", "已解锁", "ปลดล็อกแล้ว"],
  "Chưa mở khóa": ["Locked", "未解放", "잠김", "未解锁", "ยังไม่ปลดล็อก"],
  "Đơn #{c}": ["Order #{c}", "注文 #{c}", "주문 #{c}", "订单 #{c}", "คำสั่งซื้อ #{c}"],

  /* Cấp độ */
  "Nhiệm vụ": ["Missions", "ミッション", "미션", "任务", "ภารกิจ"],
  "Thành tích": ["Achievements", "実績", "업적", "成就", "ความสำเร็จ"],
  "Lên cấp {n}": ["Reached level {n}", "レベル {n} に到達", "레벨 {n} 달성", "升到 {n} 级", "ขึ้นเลเวล {n}"],
  "Cần thêm {x} XP để lên cấp {n}": ["{x} more XP to reach level {n}", "レベル {n} まであと {x} XP", "레벨 {n}까지 {x} XP 남음", "还需 {x} XP 升到 {n} 级", "อีก {x} XP จะขึ้นเลเวล {n}"],
  "Đơn đã giao": ["Orders delivered", "配達済みの注文", "배달 완료 주문", "已送达订单", "คำสั่งซื้อที่จัดส่งแล้ว"],
  "Phần thưởng cấp tiếp theo": ["Next level reward", "次のレベルの報酬", "다음 레벨 보상", "下一级奖励", "รางวัลเลเวลถัดไป"],
  "Danh hiệu kế tiếp: {n} (cấp {l})": ["Next title: {n} (level {l})", "次の称号: {n}（レベル {l}）", "다음 칭호: {n} (레벨 {l})", "下一个称号：{n}（{l} 级）", "ฉายาถัดไป: {n} (เลเวล {l})"],
  "Cách nhận XP": ["How to earn XP", "XP の獲得方法", "XP 얻는 방법", "如何获得 XP", "วิธีรับ XP"],
  "Hoàn thành đơn hàng": ["Complete an order", "注文を完了する", "주문 완료", "完成订单", "ทำคำสั่งซื้อให้สำเร็จ"],
  "món": ["dish", "品", "메뉴", "道菜", "เมนู"],
  "Hoàn thành nhiệm vụ": ["Complete missions", "ミッションを完了する", "미션 완료", "完成任务", "ทำภารกิจให้สำเร็จ"],
  "Đạt thành tích": ["Earn achievements", "実績を達成する", "업적 달성", "达成成就", "ปลดล็อกความสำเร็จ"],
  "Giữ chuỗi ngày": ["Keep your streaks", "連続記録を続ける", "연속 기록 유지", "保持连续记录", "รักษาสถิติต่อเนื่อง"],
  "Danh hiệu": ["Titles", "称号", "칭호", "称号", "ฉายา"],
  "Lịch sử lên cấp": ["Level-up history", "レベルアップ履歴", "레벨 업 기록", "升级记录", "ประวัติการเลเวลอัป"],
  "Chưa lên cấp lần nào – hoàn thành đơn hàng để nhận XP nhé!": ["No level-ups yet – complete orders to earn XP!", "まだレベルアップしていません – 注文を完了して XP を獲得しよう！", "아직 레벨 업 기록이 없어요 – 주문을 완료하고 XP를 받으세요!", "还没有升级过 – 完成订单来获得 XP 吧！", "ยังไม่เคยเลเวลอัป – ทำคำสั่งซื้อให้สำเร็จเพื่อรับ XP นะ!"],
  "Lịch sử XP & Xu": ["XP & Coins history", "XP とコインの履歴", "XP & 코인 기록", "XP 与金币记录", "ประวัติ XP และเหรียญ"],
  "Chưa có hoạt động nào": ["No activity yet", "まだアクティビティはありません", "아직 활동이 없어요", "还没有任何动态", "ยังไม่มีกิจกรรม"],

  /* Chuỗi ngày */
  "Tháng trước": ["Previous month", "前の月", "이전 달", "上个月", "เดือนก่อน"],
  "Tháng sau": ["Next month", "次の月", "다음 달", "下个月", "เดือนถัดไป"],
  "Đã hoàn thành": ["Done", "達成", "완료", "已完成", "ทำแล้ว"],
  "Chưa hoàn thành": ["Not done", "未達成", "미완료", "未完成", "ยังไม่ได้ทำ"],
  "{n} ngày trong tháng": ["{n} days this month", "今月 {n} 日", "이번 달 {n}일", "本月 {n} 天", "{n} วันในเดือนนี้"],
  "Chuỗi đăng nhập": ["Login streak", "ログイン連続記録", "연속 로그인", "连续登录", "เข้าใช้ต่อเนื่อง"],
  "Chuỗi đơn hàng": ["Order streak", "注文連続記録", "연속 주문", "连续下单", "สั่งต่อเนื่อง"],
  "ngày liên tiếp": ["days in a row", "日連続", "일 연속", "天连续", "วันติดต่อกัน"],
  "Dài nhất: {n} ngày": ["Longest: {n} days", "最長: {n} 日", "최장: {n}일", "最长：{n} 天", "นานที่สุด: {n} วัน"],
  "Hôm nay đã hoàn thành": ["Done for today", "今日は達成済み", "오늘 완료", "今日已完成", "วันนี้ทำแล้ว"],
  "Hôm nay chưa điểm danh": ["Not checked in today", "今日はまだチェックインしていません", "오늘 아직 출석하지 않았어요", "今天还没签到", "วันนี้ยังไม่ได้เช็กอิน"],
  "Hôm nay chưa có đơn giao thành công": ["No delivered order today yet", "今日はまだ配達完了の注文がありません", "오늘 아직 배달 완료된 주문이 없어요", "今天还没有送达的订单", "วันนี้ยังไม่มีคำสั่งซื้อที่จัดส่งสำเร็จ"],
  "Phần thưởng chuỗi": ["Streak rewards", "連続記録の報酬", "연속 기록 보상", "连续奖励", "รางวัลสถิติต่อเนื่อง"],
  "Đã nhận": ["Claimed", "受け取り済み", "받음", "已领取", "รับแล้ว"],
  "Còn {n} ngày": ["{n} days to go", "あと {n} 日", "{n}일 남음", "还差 {n} 天", "อีก {n} วัน"],
  "Phần thưởng tính lại từ đầu khi chuỗi bị ngắt.": ["Rewards start over when a streak breaks.", "連続記録が途切れると報酬は最初からになります。", "연속 기록이 끊기면 보상은 처음부터 다시 시작돼요.", "连续记录中断后，奖励将重新计算。", "เมื่อสถิติต่อเนื่องขาด รางวัลจะเริ่มนับใหม่"],

  /* Nhiệm vụ */
  "Nhiệm vụ hôm nay": ["Today's missions", "今日のミッション", "오늘의 미션", "今日任务", "ภารกิจวันนี้"],
  "Làm mới lúc 0:00": ["Resets at 0:00", "0:00 にリセット", "0:00에 초기화", "0:00 刷新", "รีเซ็ตเวลา 0:00"],
  "Nhận": ["Claim", "受け取る", "받기", "领取", "รับ"],
  "Điểm danh hôm nay": ["Check in today", "今日のチェックイン", "오늘 출석하기", "今日签到", "เช็กอินวันนี้"],
  "Xem {n} món khác nhau": ["View {n} different dishes", "{n} 種類の料理を見る", "서로 다른 메뉴 {n}개 보기", "浏览 {n} 道不同的菜", "ดูเมนูที่ต่างกัน {n} เมนู"],
  "Ghé xem bộ sưu tập Shipper": ["Visit the Shipper collection", "Shipper コレクションを見る", "Shipper 컬렉션 둘러보기", "看看 Shipper 收藏", "แวะดูคอลเลกชัน Shipper"],
  "Hoàn thành {n} đơn hàng": ["Complete {n} orders", "注文を {n} 件完了する", "주문 {n}건 완료", "完成 {n} 笔订单", "ทำคำสั่งซื้อให้สำเร็จ {n} รายการ"],

  /* Thành tích */
  "Đơn hàng đầu tiên": ["First order", "初めての注文", "첫 주문", "第一笔订单", "คำสั่งซื้อแรก"],
  "{n} đơn hàng": ["{n} orders", "{n} 件の注文", "주문 {n}건", "{n} 笔订单", "{n} คำสั่งซื้อ"],
  "Sưu tầm {n} Shipper": ["Collect {n} Shippers", "Shipper を {n} 人集める", "Shipper {n}명 모으기", "收集 {n} 位 Shipper", "สะสม Shipper {n} ตัว"],
  "Sở hữu {n} Shipper": ["Own {n} Shippers", "Shipper を {n} 人所有", "Shipper {n}명 보유", "拥有 {n} 位 Shipper", "มี Shipper {n} ตัว"],
  "Hoàn thành bộ sưu tập Shipper": ["Complete the Shipper collection", "Shipper コレクションを完成", "Shipper 컬렉션 완성", "集齐 Shipper 收藏", "สะสม Shipper ให้ครบ"],
  "Nhận {n} quốc kỳ": ["Get {n} flags", "国旗を {n} 枚獲得", "국기 {n}개 받기", "获得 {n} 面国旗", "รับธงชาติ {n} ผืน"],
  "Sưu tầm đủ quốc kỳ": ["Collect every flag", "国旗をすべて集める", "국기 모두 모으기", "集齐所有国旗", "สะสมธงชาติให้ครบ"],
  "Chuỗi đăng nhập {n} ngày": ["{n}-day login streak", "ログイン {n} 日連続", "{n}일 연속 로그인", "连续登录 {n} 天", "เข้าใช้ต่อเนื่อง {n} วัน"],
  "Đăng nhập liên tiếp {n} ngày": ["Log in {n} days in a row", "{n} 日連続でログイン", "{n}일 연속 로그인하기", "连续登录 {n} 天", "เข้าใช้ติดต่อกัน {n} วัน"],
  "Chuỗi đơn hàng {n} ngày": ["{n}-day order streak", "注文 {n} 日連続", "{n}일 연속 주문", "连续下单 {n} 天", "สั่งต่อเนื่อง {n} วัน"],
  "Hoàn thành đơn {n} ngày liên tiếp": ["Complete orders {n} days in a row", "{n} 日連続で注文を完了", "{n}일 연속 주문 완료", "连续 {n} 天完成订单", "ทำคำสั่งซื้อสำเร็จติดต่อกัน {n} วัน"],
  "Nếm thử cả thực đơn": ["Taste the whole menu", "メニューを全制覇", "전 메뉴 맛보기", "尝遍整个菜单", "ชิมให้ครบทุกเมนู"],
  "Đặt đủ {n} món khác nhau": ["Order all {n} different dishes", "{n} 種類の料理をすべて注文", "서로 다른 메뉴 {n}개 모두 주문", "点齐 {n} 道不同的菜", "สั่งครบ {n} เมนูที่ต่างกัน"],
  "Đạt cấp {n}": ["Reach level {n}", "レベル {n} に到達", "레벨 {n} 달성", "达到 {n} 级", "ถึงเลเวล {n}"],

  /* 12 nhóm Shipper */
  "Trái cây": ["Fruits", "フルーツ", "과일", "水果", "ผลไม้"],
  "Rau củ": ["Vegetables", "野菜", "채소", "蔬菜", "ผัก"],
  "Đồ ăn": ["Food", "フード", "음식", "食物", "อาหาร"],
  "Bánh ngọt": ["Sweets", "スイーツ", "디저트", "甜点", "ขนมหวาน"],
  "Đồ uống": ["Drinks", "ドリンク", "음료", "饮品", "เครื่องดื่ม"],
  "Động vật": ["Animals", "動物", "동물", "动物", "สัตว์"],
  "Thú cưng": ["Pets", "ペット", "반려동물", "宠物", "สัตว์เลี้ยง"],
  "Động vật hoang dã": ["Wildlife", "野生動物", "야생 동물", "野生动物", "สัตว์ป่า"],
  "Chim": ["Birds", "鳥", "새", "鸟类", "นก"],
  "Sinh vật biển": ["Sea life", "海の生き物", "바다 생물", "海洋生物", "สัตว์ทะเล"],
  "Côn trùng": ["Insects", "昆虫", "곤충", "昆虫", "แมลง"],
  "Các emoji khác": ["Other emoji", "その他の絵文字", "기타 이모지", "其他表情", "อีโมจิอื่น ๆ"],
  "Chọn quốc gia": ["Choose a country", "国を選ぶ", "국가 선택", "选择国家", "เลือกประเทศ"],
  "Đang cập nhật": ["Coming soon", "準備中", "업데이트 중", "更新中", "กำลังอัปเดต"],
  "Món ăn {c}": ["{c} dishes", "{c}の料理", "{c} 요리", "{c}美食", "อาหาร{c}"],
  "Món ăn {c} đang được cập nhật. Trong lúc chờ, bạn thử món Việt Nam nhé!": ["{c} dishes are coming soon. Meanwhile, try some Vietnamese food!", "{c}の料理は準備中です。それまでベトナム料理をどうぞ!", "{c} 요리는 준비 중이에요. 그동안 베트남 요리를 맛보세요!", "{c}美食正在更新中。等待期间,先尝尝越南菜吧!", "อาหาร{c}กำลังอัปเดต ระหว่างนี้ลองอาหารเวียดนามก่อนนะ!"],
  "Xem món Việt Nam": ["See Vietnamese dishes", "ベトナム料理を見る", "베트남 요리 보기", "查看越南菜", "ดูอาหารเวียดนาม"],
  "Ngôn ngữ & tiền tệ": ["Language & currency", "言語と通貨", "언어 및 통화", "语言和货币", "ภาษาและสกุลเงิน"],
  "Vuốt ngang để xem thêm": ["Swipe for more", "横にスワイプ", "옆으로 밀어 더 보기", "左右滑动查看更多", "ปัดเพื่อดูเพิ่ม"],
  "Giao diện & thông báo": ["Appearance & notifications", "外観と通知", "화면 및 알림", "外观和通知", "หน้าตาและการแจ้งเตือน"],
  "Cá nhân": ["Me", "マイページ", "내 정보", "我的", "ของฉัน"],
  "Thành tích & bộ sưu tập": ["Achievements & collections", "実績とコレクション", "업적 및 컬렉션", "成就与收藏", "ความสำเร็จและคอลเลกชัน"],
  "Dữ liệu được tự động lưu trên máy này. Xóa dữ liệu cần xác nhận và không thể hoàn tác.": ["Your data is saved automatically on this device. Deleting it needs confirmation and can't be undone.", "データはこの端末に自動保存されます。削除には確認が必要で、元に戻せません。", "데이터는 이 기기에 자동 저장돼요. 삭제하려면 확인이 필요하며 되돌릴 수 없어요.", "数据会自动保存在此设备上。删除需要确认,且无法撤销。", "ข้อมูลถูกบันทึกอัตโนมัติในเครื่องนี้ การลบต้องยืนยันและย้อนกลับไม่ได้"],
  "Mở khóa nhờ món {d}": ["Unlocked by {d}", "{d}で解放", "{d} 주문으로 잠금 해제", "通过{d}解锁", "ปลดล็อกจาก {d}"],
  "Đặt món {c} để mở khóa": ["Order a {c} dish to unlock", "{c}の料理を注文して解放", "{c} 요리를 주문해 잠금 해제", "点一道{c}菜即可解锁", "สั่งอาหาร{c}เพื่อปลดล็อก"],
  "Chưa có món – đang cập nhật": ["No dishes yet – coming soon", "料理はまだありません – 準備中", "아직 요리가 없어요 – 업데이트 중", "暂无菜品 – 更新中", "ยังไม่มีเมนู – กำลังอัปเดต"],
  "{n} nước đã có món": ["{n} countries with dishes", "料理がある国: {n}", "요리가 있는 나라 {n}곳", "{n}个国家已有菜品", "มีเมนูแล้ว {n} ประเทศ"],
  "Món ăn các nước khác đang cập nhật – quay lại sau nhé!": ["Dishes from other countries are coming soon – check back later!", "他の国の料理は準備中です。また見に来てね!", "다른 나라 요리는 준비 중이에요 – 나중에 다시 와 주세요!", "其他国家的菜品正在更新 – 稍后再来看看吧!", "อาหารประเทศอื่นกำลังอัปเดต – แวะมาใหม่นะ!"],
  "Đặt món của một nước và nhận hàng thành công để mở khóa quốc kỳ nước đó.": ["Order a country's dish and get it delivered to unlock that country's flag.", "国の料理を注文して配達が完了すると、その国の国旗が解放されます。", "한 나라의 요리를 주문해 배달이 완료되면 그 나라 국기가 열려요.", "点一道某国的菜并成功送达,即可解锁该国国旗。", "สั่งอาหารของประเทศใดและได้รับสำเร็จ เพื่อปลดล็อกธงชาติประเทศนั้น"],
  "Xem món {c}": ["See {c} dishes", "{c}の料理を見る", "{c} 요리 보기", "查看{c}菜", "ดูอาหาร{c}"],
  "Giỏ hàng, đơn hàng, Shipper, quốc kỳ, cấp độ, Xu và chuỗi ngày trên máy này sẽ bị xóa vĩnh viễn.": ["Your cart, orders, Shippers, flags, level, Coins and streaks on this device will be permanently deleted.", "この端末のカート、注文、Shipper、国旗、レベル、コイン、連続記録が完全に削除されます。", "이 기기의 장바구니, 주문, Shipper, 국기, 레벨, 코인, 연속 기록이 영구 삭제돼요.", "此设备上的购物车、订单、Shipper、国旗、等级、金币和连续记录将被永久删除。", "ตะกร้า คำสั่งซื้อ Shipper ธงชาติ เลเวล เหรียญ และสถิติต่อเนื่องในเครื่องนี้จะถูกลบถาวร"],
  "Đã xóa toàn bộ dữ liệu": ["All data deleted", "すべてのデータを削除しました", "모든 데이터가 삭제되었어요", "已删除全部数据", "ลบข้อมูลทั้งหมดแล้ว"],
});

/* ---------- Từ điển: cài ứng dụng web & trang tài liệu ---------- */
Object.assign(TR, {
  "Cài đặt ứng dụng": ["Install app", "アプリをインストール", "앱 설치", "安装应用", "ติดตั้งแอป"],
  "Ứng dụng Giao Ăn Ngon": ["Giao Ăn Ngon app", "Giao Ăn Ngonアプリ", "Giao Ăn Ngon 앱", "Giao Ăn Ngon 应用", "แอป Giao Ăn Ngon"],
  "Cài ứng dụng để mở nhanh từ màn hình chính và dùng cả khi không có mạng.": ["Install the app to open it right from your home screen and use it even offline.", "アプリをインストールすると、ホーム画面からすぐに開け、オフラインでも使えます。", "앱을 설치하면 홈 화면에서 바로 열 수 있고 오프라인에서도 사용할 수 있어요.", "安装应用后，可从主屏幕快速打开，离线也能使用。", "ติดตั้งแอปเพื่อเปิดได้ทันทีจากหน้าจอหลักและใช้งานได้แม้ออฟไลน์"],
  "Đang dùng ứng dụng đã cài": ["You're using the installed app", "インストール済みのアプリを使用中", "설치된 앱을 사용 중이에요", "正在使用已安装的应用", "กำลังใช้แอปที่ติดตั้งแล้ว"],
  "Đã cài trên máy này – mở bằng biểu tượng trên màn hình chính.": ["Installed on this device – open it from the icon on your home screen.", "この端末にインストール済みです。ホーム画面のアイコンから開いてください。", "이 기기에 설치되어 있어요. 홈 화면의 아이콘으로 여세요.", "已安装在此设备上，请通过主屏幕上的图标打开。", "ติดตั้งในเครื่องนี้แล้ว เปิดจากไอคอนบนหน้าจอหลักได้เลย"],
  "Đã cài đặt": ["Installed", "インストール済み", "설치됨", "已安装", "ติดตั้งแล้ว"],
  "Cài lại": ["Reinstall", "再インストール", "다시 설치", "重新安装", "ติดตั้งใหม่"],
  "Hướng dẫn cài đặt": ["How to install", "インストール方法", "설치 방법", "安装方法", "วิธีติดตั้ง"],
  "Đã cài đặt ứng dụng Giao Ăn Ngon": ["Giao Ăn Ngon app installed", "Giao Ăn Ngonアプリをインストールしました", "Giao Ăn Ngon 앱이 설치되었어요", "已安装 Giao Ăn Ngon 应用", "ติดตั้งแอป Giao Ăn Ngon แล้ว"],
  "Đang cài đặt…": ["Installing…", "インストール中…", "설치 중…", "正在安装…", "กำลังติดตั้ง…"],
  "Cài thành ứng dụng thật (WebAPK), không phải lối tắt": ["Installs as a real app (WebAPK), not a shortcut", "ショートカットではなく本物のアプリ（WebAPK）としてインストール", "바로가기가 아닌 실제 앱(WebAPK)으로 설치", "安装为真正的应用（WebAPK），而非快捷方式", "ติดตั้งเป็นแอปจริง (WebAPK) ไม่ใช่ทางลัด"],
  "Mở bằng Chrome": ["Open in Chrome", "Chromeで開く", "Chrome으로 열기", "用 Chrome 打开", "เปิดด้วย Chrome"],
  "Để sau": ["Later", "あとで", "나중에", "以后再说", "ไว้ทีหลัง"],
  "Hướng dẫn": ["Guide", "ガイド", "가이드", "指南", "คู่มือ"],
  "Quyền riêng tư": ["Privacy", "プライバシー", "개인정보", "隐私", "ความเป็นส่วนตัว"],
  "Điều khoản": ["Terms", "利用規約", "약관", "条款", "ข้อกำหนด"],
  "Ứng dụng & hỗ trợ": ["App & support", "アプリとサポート", "앱 및 지원", "应用与帮助", "แอปและความช่วยเหลือ"],
  "Cập nhật lần cuối: {d}": ["Last updated: {d}", "最終更新日：{d}", "최종 업데이트: {d}", "最后更新：{d}", "อัปเดตล่าสุด: {d}"],
  "Mục lục": ["Contents", "目次", "목차", "目录", "สารบัญ"],
  "Tài liệu khác": ["Other documents", "その他のドキュメント", "다른 문서", "其他文档", "เอกสารอื่น ๆ"],
  "Lên đầu trang": ["Back to top", "ページの先頭へ", "맨 위로", "返回顶部", "กลับขึ้นด้านบน"],
});

/* ---------- Từ điển: khung nổi theo dõi đơn ---------- */
Object.assign(TR, {
  "Đang xác nhận đơn": ["Confirming order", "注文確認中", "주문 확인 중", "正在确认订单", "กำลังยืนยันคำสั่งซื้อ"],
  "Đang chuẩn bị món": ["Preparing your food", "調理中", "음식 준비 중", "正在备餐", "กำลังเตรียมอาหาร"],
  "Đang trên đường": ["On the way", "配達中", "배달 중", "配送中", "กำลังจัดส่ง"],
  "{s} — chạm để theo dõi": ["{s} — tap to track", "{s} — タップで追跡", "{s} — 눌러서 추적", "{s} — 点按查看", "{s} — แตะเพื่อติดตาม"],
  "Ẩn khung theo dõi đơn": ["Hide order tracker", "注文トラッカーを隠す", "주문 추적 숨기기", "隐藏订单追踪", "ซ่อนตัวติดตามคำสั่งซื้อ"],
  "Đã ẩn – xem lại trong mục Đơn hàng": ["Hidden – find it again in Orders", "非表示にしました。「注文」から確認できます", "숨겼어요. '주문'에서 다시 볼 수 있어요", "已隐藏，可在“订单”中再次查看", "ซ่อนแล้ว ดูได้อีกครั้งในคำสั่งซื้อ"],
});

/* ---------- Mã QR (tự tạo, không cần mạng) ---------- */
const QR = (() => {
  const ECC_M = [-1, 10, 16, 26, 18, 24, 16, 18, 22, 22, 26, 30, 22, 22, 24, 24, 28, 28, 26, 26, 26, 26, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28, 28];
  const BLK_M = [-1, 1, 1, 1, 2, 2, 4, 4, 4, 5, 5, 5, 8, 9, 9, 10, 10, 11, 13, 14, 16, 17, 17, 18, 20, 21, 23, 25, 26, 28, 29, 31, 33, 35, 37, 38, 40, 43, 45, 47, 49];

  function rawModules(v) {
    let r = (16 * v + 128) * v + 64;
    if (v >= 2) {
      const na = Math.floor(v / 7) + 2;
      r -= (25 * na - 10) * na - 55;
      if (v >= 7) r -= 36;
    }
    return r;
  }
  const dataCodewords = (v) => Math.floor(rawModules(v) / 8) - ECC_M[v] * BLK_M[v];

  function gmul(x, y) {
    let z = 0;
    for (let i = 7; i >= 0; i--) {
      z = (z << 1) ^ ((z >>> 7) * 0x11D);
      z ^= ((y >>> i) & 1) * x;
    }
    return z & 0xFF;
  }
  function rsDivisor(deg) {
    const r = new Array(deg).fill(0);
    r[deg - 1] = 1;
    let root = 1;
    for (let i = 0; i < deg; i++) {
      for (let j = 0; j < r.length; j++) {
        r[j] = gmul(r[j], root);
        if (j + 1 < r.length) r[j] ^= r[j + 1];
      }
      root = gmul(root, 0x02);
    }
    return r;
  }
  function rsRemainder(data, div) {
    const r = new Array(div.length).fill(0);
    for (const b of data) {
      const f = b ^ r.shift();
      r.push(0);
      for (let i = 0; i < div.length; i++) r[i] ^= gmul(div[i], f);
    }
    return r;
  }

  function encode(text) {
    const bytes = Array.from(new TextEncoder().encode(text));
    let ver = 1;
    for (; ver <= 40; ver++) {
      const ccBits = ver <= 9 ? 8 : 16;
      if (4 + ccBits + bytes.length * 8 <= dataCodewords(ver) * 8) break;
    }
    if (ver > 40) throw new Error('Dữ liệu quá dài cho mã QR');
    const ccBits = ver <= 9 ? 8 : 16;
    const cap = dataCodewords(ver) * 8;
    const bits = [];
    const put = (val, len) => { for (let i = len - 1; i >= 0; i--) bits.push((val >>> i) & 1); };
    put(4, 4); put(bytes.length, ccBits);
    bytes.forEach((b) => put(b, 8));
    put(0, Math.min(4, cap - bits.length));
    put(0, (8 - bits.length % 8) % 8);
    for (let p = 0xEC; bits.length < cap; p ^= 0xEC ^ 0x11) put(p, 8);
    const data = [];
    for (let i = 0; i < bits.length; i += 8) {
      let b = 0;
      for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
      data.push(b);
    }

    /* Thêm mã sửa lỗi và đan xen */
    const nb = BLK_M[ver], eccLen = ECC_M[ver];
    const rawCw = Math.floor(rawModules(ver) / 8);
    const nShort = nb - rawCw % nb;
    const shortLen = Math.floor(rawCw / nb);
    const div = rsDivisor(eccLen);
    const blocks = [];
    for (let i = 0, k = 0; i < nb; i++) {
      const dat = data.slice(k, k + shortLen - eccLen + (i < nShort ? 0 : 1));
      k += dat.length;
      const ecc = rsRemainder(dat, div);
      if (i < nShort) dat.push(0);
      blocks.push(dat.concat(ecc));
    }
    const all = [];
    for (let i = 0; i < blocks[0].length; i++) {
      blocks.forEach((b, j) => { if (i !== shortLen - eccLen || j >= nShort) all.push(b[i]); });
    }

    /* Vẽ ma trận */
    const size = ver * 4 + 17;
    const mod = Array.from({ length: size }, () => new Array(size).fill(false));
    const fn = Array.from({ length: size }, () => new Array(size).fill(false));
    const setF = (x, y, dark) => { mod[y][x] = dark; fn[y][x] = true; };

    for (let i = 0; i < size; i++) { setF(6, i, i % 2 === 0); setF(i, 6, i % 2 === 0); }
    const finder = (cx, cy) => {
      for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
        const d = Math.max(Math.abs(dx), Math.abs(dy)), x = cx + dx, y = cy + dy;
        if (x >= 0 && x < size && y >= 0 && y < size) setF(x, y, d !== 2 && d !== 4);
      }
    };
    finder(3, 3); finder(size - 4, 3); finder(3, size - 4);
    if (ver > 1) {
      const na = Math.floor(ver / 7) + 2;
      const step = Math.floor((ver * 8 + na * 3 + 5) / (na * 4 - 4)) * 2;
      const pos = [6];
      for (let p = size - 7; pos.length < na; p -= step) pos.splice(1, 0, p);
      for (let i = 0; i < na; i++) for (let j = 0; j < na; j++) {
        if ((i === 0 && j === 0) || (i === 0 && j === na - 1) || (i === na - 1 && j === 0)) continue;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++)
          setF(pos[i] + dx, pos[j] + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1);
      }
    }
    const drawFormat = (mask) => {
      const d = (0 << 3) | mask; /* mức sửa lỗi M = 00 */
      let r = d;
      for (let i = 0; i < 10; i++) r = (r << 1) ^ ((r >>> 9) * 0x537);
      const b = ((d << 10) | r) ^ 0x5412;
      const g = (i) => ((b >>> i) & 1) !== 0;
      for (let i = 0; i <= 5; i++) setF(8, i, g(i));
      setF(8, 7, g(6)); setF(8, 8, g(7)); setF(7, 8, g(8));
      for (let i = 9; i < 15; i++) setF(14 - i, 8, g(i));
      for (let i = 0; i < 8; i++) setF(size - 1 - i, 8, g(i));
      for (let i = 8; i < 15; i++) setF(8, size - 15 + i, g(i));
      setF(8, size - 8, true);
    };
    drawFormat(0);
    if (ver >= 7) {
      let r = ver;
      for (let i = 0; i < 12; i++) r = (r << 1) ^ ((r >>> 11) * 0x1F25);
      const b = (ver << 12) | r;
      for (let i = 0; i < 18; i++) {
        const bit = ((b >>> i) & 1) !== 0, a = size - 11 + i % 3, c = Math.floor(i / 3);
        setF(a, c, bit); setF(c, a, bit);
      }
    }
    /* Đặt dữ liệu */
    let bi = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let v = 0; v < size; v++) for (let j = 0; j < 2; j++) {
        const x = right - j, up = ((right + 1) & 2) === 0, y = up ? size - 1 - v : v;
        if (!fn[y][x] && bi < all.length * 8) { mod[y][x] = ((all[bi >>> 3] >>> (7 - (bi & 7))) & 1) !== 0; bi++; }
      }
    }
    const maskFn = [
      (x, y) => (x + y) % 2 === 0, (x, y) => y % 2 === 0, (x) => x % 3 === 0, (x, y) => (x + y) % 3 === 0,
      (x, y) => (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0, (x, y) => (x * y) % 2 + (x * y) % 3 === 0,
      (x, y) => ((x * y) % 2 + (x * y) % 3) % 2 === 0, (x, y) => ((x + y) % 2 + (x * y) % 3) % 2 === 0
    ];
    const applyMask = (m) => {
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++)
        if (!fn[y][x] && maskFn[m](x, y)) mod[y][x] = !mod[y][x];
    };
    const penalty = () => {
      let p = 0, dark = 0;
      for (let y = 0; y < size; y++) {
        let rc = 1, cc = 1;
        for (let x = 0; x < size; x++) {
          if (mod[y][x]) dark++;
          if (x > 0) {
            if (mod[y][x] === mod[y][x - 1]) { rc++; if (rc === 5) p += 3; else if (rc > 5) p++; } else rc = 1;
            if (mod[x][y] === mod[x - 1][y]) { cc++; if (cc === 5) p += 3; else if (cc > 5) p++; } else cc = 1;
          }
          if (x < size - 1 && y < size - 1) {
            const c = mod[y][x];
            if (c === mod[y][x + 1] && c === mod[y + 1][x] && c === mod[y + 1][x + 1]) p += 3;
          }
        }
      }
      const total = size * size;
      p += Math.max(0, Math.ceil(Math.abs(dark * 20 - total * 10) / total) - 1) * 10;
      return p;
    };
    let best = 0, bestP = Infinity;
    for (let m = 0; m < 8; m++) {
      applyMask(m); drawFormat(m);
      const pn = penalty();
      if (pn < bestP) { bestP = pn; best = m; }
      applyMask(m);
    }
    applyMask(best); drawFormat(best);
    return { size, get: (x, y) => mod[y][x] };
  }

  function draw(canvas, text, scale) {
    const q = encode(text);
    const border = 4, s = scale || 8, n = q.size + border * 2;
    canvas.width = n * s; canvas.height = n * s;
    const c = canvas.getContext('2d');
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, n * s, n * s);
    c.fillStyle = '#111111';
    for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++)
      if (q.get(x, y)) c.fillRect((x + border) * s, (y + border) * s, s, s);
    return canvas;
  }
  return { encode, draw };
})();

/* ---------- Thành phần giao diện dùng chung ---------- */
const HERO_DESC = 'Trang web giả lập đặt đồ ăn trực tuyến, nơi bạn tự do xem món, chọn món và tạo đơn hàng theo ý thích. <strong>Hoàn toàn không có giao hàng thật, không có trả tiền thật, không phát sinh chi phí hay nghĩa vụ nào.</strong> Được xây dựng riêng để <strong>thỏa mãn nhu cầu tinh thần:</strong> giải tỏa cơn thèm, thỏa thích xem món ngon, tưởng tượng thưởng thức hay đơn giản chỉ có vài phút trải nghiệm vui vẻ, thoải mái và hoàn toàn không có gánh nặng nào.';
function img(d, extra = '') {
  const lazy = extra.includes('loading=') ? '' : 'loading="lazy"';
  return `<img src="${esc(d.img)}" alt="${esc(dName(d))}" ${lazy} decoding="async" referrerpolicy="no-referrer" ${extra} onload="this.parentNode.classList.add('ok')" onerror="this.classList.add('err');this.parentNode.classList.add('ok')">`;
}
const ph = (d, cls = '', attrs = '') => `<div class="ph ${cls}" data-e="${d.emoji}" ${attrs}>${img(d)}</div>`;
function stars(r) {
  return `<span class="stars" style="--p:${clamp(r / 5 * 100, 0, 100)}%" aria-label="${esc(t('{r} sao', { r: fmtRating(r) }))}"><span class="s-bg">★★★★★</span><span class="s-fg">★★★★★</span></span>`;
}
function cartBtn() {
  const n = cartCount();
  return `<button class="cart-btn" data-go="#/cart" aria-label="${esc(t('Giỏ hàng'))}">${ic('cart')}<span class="badge ${n ? '' : 'hide'}" data-cartn>${n > 99 ? '99+' : n}</span></button>`;
}
function topbar(title, opt = {}) {
  return `<header class="topbar"><div class="tb-in">
    <button class="tb-back" data-act="back" aria-label="${esc(t('Quay lại'))}">${ic('back')}<span>${t('Quay lại')}</span></button>
    <h1 class="tb-title">${esc(title)}</h1>
    ${opt.noCart ? '<span class="tb-sp"></span>' : cartBtn()}
  </div></header>`;
}
const pageCls = () => 'wrap page' + (UI.soft ? '' : ' anim');
function footer() {
  return `<footer class="ftr">
    <div>© ${new Date().getFullYear()} 🍜 Giao Ăn <b>Ngon</b> — ${t('Trang giả lập vui vẻ: không giao hàng thật, không thu tiền thật.')}</div>
    ${ftLinks()}
    <div class="net" id="netState">${netHtml()}</div>
  </footer>`;
}
function netHtml() {
  return navigator.onLine ? `<i class="dot live"></i> ${t('Đang trực tuyến')}` : `<i class="dot off"></i> ${t('Ngoại tuyến – vẫn dùng bình thường')}`;
}
function emptyBox(e, t, s, btn = '') {
  return `<div class="empty"><div class="empty-e">${e}</div><h3>${t}</h3><p>${s}</p>${btn}</div>`;
}

function card(d, i = 0) {
  return `<article class="card" style="--d:${Math.min(i, 12) * 45}ms">
    <div class="card-img ph" data-e="${d.emoji}" data-go="#/dish/${d.id}" role="link" tabindex="0" aria-label="${esc(t('Xem {n}', { n: dName(d) }))}">
      ${img(d)}<span class="rate-chip">${ic('star', 'fill')} ${fmtRating(d.rating)}</span>
    </div>
    <div class="card-b">
      <h3 class="card-n" data-go="#/dish/${d.id}">${esc(dName(d))}</h3>
      <div class="stars-row">${stars(d.rating)} <b>${fmtRating(d.rating)}</b></div>
      <div class="card-f">
        <span class="price">${fmt(d.price)}</span>
        <button class="add-mini" data-act="quickadd" data-v="${d.id}" aria-label="${esc(t('Thêm {n} vào giỏ', { n: dName(d) }))}">${ic('plus')}</button>
      </div>
    </div>
  </article>`;
}
function sortList(list) {
  const a = list.slice();
  if (S.sort === 'desc') a.sort((x, y) => y.price - x.price || x.id - y.id);
  else if (S.sort === 'asc') a.sort((x, y) => x.price - y.price || x.id - y.id);
  return a;
}
function filterQ(list, q) {
  const n = norm(q);
  if (!n) return list;
  return list.filter((d) => norm(d.name).includes(n) || norm(d.desc).includes(n) || norm(dName(d)).includes(n) || norm(dDesc(d)).includes(n) ||
    d.giavi.concat(d.ankem).some((o) => norm(o[0]).includes(n) || norm(oName(o[0])).includes(n)));
}
function gridHtml(list, q) {
  if (!list.length) {
    return q ? `<div style="grid-column:1/-1">${emptyBox('🔍', t('Không tìm thấy món nào'), t('Không có món phù hợp với “{q}”. Thử từ khoá khác nhé!', { q: esc(q) }))}</div>`
             : `<div style="grid-column:1/-1">${emptyBox('🍽️', t('Chưa có món'), t('Danh sách đang trống.'))}</div>`;
  }
  return list.map(card).join('');
}

function acc(id, icon, title, body, opt = {}) {
  const open = UI.open.has(id);
  return `<div class="acc ${opt.sub ? 'sub' : ''} ${open ? 'open' : ''}" data-acc="${id}">
    <button class="acc-h" data-act="acc" data-v="${id}" aria-expanded="${open}">
      <span class="acc-ic">${ic(icon)}</span>
      <span class="acc-t">${title}${opt.sub_t ? `<small>${opt.sub_t}</small>` : ''}</span>
      <span class="acc-chev">${ic('down')}</span>
    </button>
    <div class="acc-b"><div class="acc-in">${body}</div></div>
  </div>`;
}
function opt(act, v, label, on, icon = '', style = '', lang = '') {
  return `<button class="opt ${on ? 'on' : ''}" data-act="${act}" data-v="${v}" ${style ? `style="${style}"` : ''}>
    ${icon ? `<span class="opt-ic">${ic(icon)}</span>` : ''}<span class="opt-t"${lang ? ` lang="${lang}"` : ''}>${label}</span><span class="tick">${ic('check')}</span>
  </button>`;
}
function notifHtml() {
  if (!('Notification' in window)) return `${ic('bell')}<span>${t('Trình duyệt này không hỗ trợ thông báo')}</span>`;
  const p = Notification.permission;
  if (p === 'granted') return `${ic('bell')}<span>${t('Thông báo giao hàng')}${('PushManager' in window) ? ' – ' + t('báo cả khi đã thoát trình duyệt') : ''}</span><b class="notif-ok">${t('Đã bật')} ✓</b>`;
  if (p === 'denied') return `${ic('bell')}<span>${t('Thông báo đang bị chặn – mở cài đặt trang web của trình duyệt để cho phép')}</span>`;
  return `${ic('bell')}<span>${t('Nhận thông báo khi giao hàng thành công')}</span><button data-act="notif">${t('Bật')}</button>`;
}
const fsLabel = () => Math.round((1 + S.fontScale * 0.08) * 100) + '%';
const fsText = () => t('Cỡ chữ hiện tại: {v}', { v: fsLabel() });
const langSub = () => langInfo().n + (L() !== 'en' ? ' · Language' : '');
const curSub = () => { const c = curInfo(); return `${c.k} (${c.s})`; };

/* ---------- Quốc gia & món theo quốc gia ---------- */
const coDishes = (c) => MENU.filter((d) => d.co === c);
/* Nước đã có món lên trước (giữ thứ tự gốc), nước chưa có món ghi "Đang cập nhật" */
const COUNTRIES = FLAGS.slice().sort((x, y) => (coDishes(y.c).length ? 1 : 0) - (coDishes(x.c).length ? 1 : 0));
const curCo = () => FLAG_BY.get(S.co) || FLAG_BY.get('VN') || COUNTRIES[0];
function coStripHtml() {
  return `<div class="co-strip" id="coStrip" role="tablist" aria-label="${esc(t('Chọn quốc gia'))}">${COUNTRIES.map((f) => {
    const n = coDishes(f.c).length, on = f.c === curCo().c;
    return `<button class="co${on ? ' on' : ''}${n ? '' : ' soon'}" role="tab" aria-selected="${on}" data-act="co" data-v="${f.c}">
      <span class="co-f emj">${f.f}</span><span class="co-n">${esc(nx(f.n))}</span><small class="co-s">${n ? t('{n} món', { n }) : t('Đang cập nhật')}</small></button>`;
  }).join('')}</div>`;
}
/* Nút sắp xếp đặt ngay trên danh sách món */
function sortChips() {
  return `<div class="sort-chips" role="group" aria-label="${esc(t('Sắp xếp'))}">
    <span class="sort-l">${ic('sort')}<b>${t('Sắp xếp')}</b></span>
    <button class="chip ${S.sort === 'desc' ? 'on' : ''}" data-act="sort" data-v="desc">${ic('sortDown')} ${t('Giá: Cao đến Thấp')} <span class="tk">${ic('check')}</span></button>
    <button class="chip ${S.sort === 'asc' ? 'on' : ''}" data-act="sort" data-v="asc">${ic('sortUp')} ${t('Giá: Thấp đến Cao')} <span class="tk">${ic('check')}</span></button>
  </div>`;
}
/* Danh sách món trên Trang chủ: theo quốc gia đang chọn; đang tìm kiếm thì tìm trong mọi quốc gia */
function menuBodyHtml() {
  const q = UI.q.trim(), f = curCo();
  if (q) {
    const list = sortList(filterQ(MENU, UI.q));
    return `<div class="sec-h menu-h"><h2 class="big-h">${ic('search')} ${t('Kết quả tìm kiếm')}</h2><span class="muted" id="menuCount">${t('{n} món', { n: list.length })}</span></div>
      ${list.length ? sortChips() : ''}<div class="grid" id="grid">${gridHtml(list, UI.q)}</div>`;
  }
  const all = coDishes(f.c), list = sortList(all);
  const head = `<div class="sec-h menu-h"><h2 class="big-h"><span class="emj">${f.f}</span> ${t('Món ăn {c}', { c: esc(nx(f.n)) })}</h2><span class="muted" id="menuCount">${all.length ? t('{n} món', { n: all.length }) : ''}</span></div>`;
  if (!all.length) {
    return head + `<div class="co-soon">${emptyBox(`<span class="emj">${f.f}</span>`, t('Đang cập nhật'),
      t('Món ăn {c} đang được cập nhật. Trong lúc chờ, bạn thử món Việt Nam nhé!', { c: esc(nx(f.n)) }),
      `<button class="btn btn-red" data-act="co" data-v="VN"><span class="emj">🇻🇳</span> ${t('Xem món Việt Nam')}</button>`)}</div>`;
  }
  return head + sortChips() + `<div class="grid" id="grid">${gridHtml(list, '')}</div>`;
}
/* Nút Ngôn ngữ · Tiền tệ trên đầu trang */
function lcBtn() {
  return `<button class="lc-btn" data-act="lc" aria-label="${esc(t('Ngôn ngữ') + ' · ' + t('Tiền tệ'))}">${ic('globe')}<span class="lc-t">${langInfo().code} · ${esc(curInfo().s)}</span></button>`;
}
function lcBodyHtml() {
  return `<div class="lc-h">${ic('globe')} ${t('Ngôn ngữ')}</div>
    <div class="opts">${LANGS.map((l) => opt('lang', l.k, `<span class="lg-code">${l.code}</span>${esc(l.n)}`, L() === l.k, '', '', l.k)).join('')}</div>
    <div class="lc-h">${ic('coin')} ${t('Tiền tệ')}</div>
    <div class="opts lc-cur">${CURS.map((c) => opt('cur', c.k, `${c.k} (${c.s})`, curInfo().k === c.k, 'coin')).join('')}</div>
    <div class="fs-val fx-note" id="fxNote">${fxNote()}</div>`;
}
function openLc() {
  modal(`<button class="m-x" data-act="close-modal" aria-label="${esc(t('Đóng'))}">${ic('x')}</button>
    <div class="lc-t1">${t('Ngôn ngữ & tiền tệ')}</div><div id="lcBody">${lcBodyHtml()}</div>`, 'lc-mo');
}
const refreshLc = () => { const b = $('#lcBody'); if (b) b.innerHTML = lcBodyHtml(); const m = $('.lc-mo .lc-t1'); if (m) m.textContent = t('Ngôn ngữ & tiền tệ'); const x = $('.lc-mo .m-x'); if (x) x.setAttribute('aria-label', t('Đóng')); };

/* ---------- Trang chủ ---------- */
function vHome() {
  const act = activeOrders().length;
  const fl = ['🍜', '🥢', '🌶️', '🥖', '🍋', '🦐', '🌿', '🍲'];
  const floaties = fl.map((e, i) => `<span class="floaty" style="left:${[4, 88, 72, 30, 52, 12, 94, 62][i]}%;top:${[8, 12, 70, 82, 6, 58, 48, 38][i]}%;animation-delay:${i * -0.9}s">${e}</span>`).join('');

  const recent = S.recent.slice(0, 10).filter((r) => byId(r.id));
  const recentHtml = recent.length
    ? `<div class="recent-row">${recent.map((r) => { const d = byId(r.id); return `
        <button class="rc" data-go="#/dish/${d.id}">
          ${ph(d)}
          <div class="rc-b"><div class="rc-n">${esc(dName(d))}</div>
          <div class="rc-t">${ic('clock')} <span>${t('Đã xem {t}', { t: `<span data-ago="${r.t}">${ago(r.t)}</span>` })}</span></div></div>
        </button>`; }).join('')}</div>`
    : `<div class="empty-mini">${t('Bạn chưa xem món nào. Chạm vào một món bên dưới để bắt đầu nhé! 👇')}</div>`;

  return `
  <header class="hdr"><div class="hdr-in">
    <a class="logo" data-go="#/" aria-label="${BRAND} – ${esc(t('Trang chủ'))}"><span class="logo-ic">🍜</span><span class="logo-t">Giao Ăn <b>Ngon</b></span></a>
    <form class="search" id="searchForm" role="search" autocomplete="off">
      <span class="search-ic">${ic('search')}</span>
      <input id="q" type="search" placeholder="${esc(t('Tìm kiếm'))}" value="${esc(UI.q)}" enterkeyhint="search" aria-label="${esc(t('Tìm kiếm món ăn'))}">
      <button type="submit" class="search-btn">${t('Tìm kiếm')}</button>
    </form>
    ${lcBtn()}
    ${cartBtn()}
  </div></header>

  <div class="${pageCls()}">
    <section class="hero">
      ${floaties}
      <div class="hero-txt">
        <h1 class="hero-title">${BRAND} | ${t('Đặt Đồ Ăn Ảo – Chỉ Vui, Không Lo Gì Cả')}</h1>
        <p class="hero-desc">${t(HERO_DESC)}</p>
      </div>
      <div class="visits" role="status" aria-label="${esc(t('Lượt truy cập'))}">
        <div class="v-num" id="vNum">${S.lastCount == null ? '—' : numFmt(S.lastCount)}</div>
      </div>
    </section>

    <section class="quick">
      <button class="qt stg" style="--d:40ms" data-go="#/orders"><span class="qt-e">🧾</span><span>${t('Đơn hàng')}</span><span class="badge ${act ? '' : 'hide'}" data-actn>${act}</span></button>
      <button class="qt qt-rand stg" style="--d:80ms" data-act="random"><span class="qt-e">${ic('dice')}</span><span>${t('Chọn ngẫu nhiên')}</span></button>
    </section>

    <div id="instSlot">${instBannerHtml()}</div>

    <section class="sec co-sec" id="countries">
      <div class="sec-h"><h2>${t('Chọn quốc gia')}</h2><span class="muted co-hint">${t('Vuốt ngang để xem thêm')} ${ic('right')}</span></div>
      ${coStripHtml()}
    </section>

    <section class="sec" id="menu">
      <div id="menuBody">${menuBodyHtml()}</div>
    </section>

    ${gSumHtml(false)}

    <section class="sec">
      <div class="sec-h"><h2>${t('Xem gần đây')}</h2><button class="more" data-go="#/recent">${t('Xem thêm')} ${ic('right')}</button></div>
      ${recentHtml}
    </section>
  </div>
  ${footer()}`;
}
function refreshGrid() {
  if (curRoute === '#/') { const m = $('#menuBody'); if (m) m.innerHTML = menuBodyHtml(); return; }
  const g = $('#grid');
  if (!g) return;
  const list = sortList(filterQ(MENU, UI.q));
  g.innerHTML = gridHtml(list, UI.q);
  const c = $('#menuCount');
  if (c) c.textContent = t('{n} món', { n: list.length });
  const hd = $('#menuHead');
  if (hd) hd.textContent = t(UI.q.trim() ? 'Kết quả tìm kiếm' : 'Tất cả món');
  const sc = $('#sortBox');
  if (sc) sc.innerHTML = list.length ? sortChips() : '';
}
/* Chọn quốc gia: chạm vào cờ, hoặc vuốt ngang trên danh sách món */
function pickCo(c, dir = 0) {
  if (!FLAG_BY.has(c)) return;
  const changed = c !== S.co;
  S.co = c; save();
  if (curRoute !== '#/') {
    UI.q = '';
    if ($('#modal-root .mo')) closeModal(true);
    go('#/');
    setTimeout(() => { const m = $('#countries'); if (m) window.scrollTo({ top: m.getBoundingClientRect().top + window.scrollY - 90 }); const sel = $(`#coStrip .co[data-v="${c}"]`), strip = $('#coStrip'); if (sel && strip) strip.scrollLeft = sel.offsetLeft - (strip.clientWidth - sel.offsetWidth) / 2; }, 80);
    return;
  }
  if (UI.q) { UI.q = ''; const q = $('#q'); if (q) q.value = ''; }
  $$('#coStrip .co').forEach((b) => { const on = b.dataset.v === c; b.classList.toggle('on', on); b.setAttribute('aria-selected', on); });
  const sel = $(`#coStrip .co[data-v="${c}"]`), strip = $('#coStrip');
  if (sel && strip) strip.scrollTo({ left: sel.offsetLeft - (strip.clientWidth - sel.offsetWidth) / 2, behavior: 'smooth' });
  const m = $('#menuBody');
  if (m && (changed || dir)) {
    m.innerHTML = menuBodyHtml();
    m.classList.remove('slide-l', 'slide-r'); void m.offsetWidth;
    m.classList.add(dir < 0 ? 'slide-r' : 'slide-l');
  }
}
function coStep(d) {
  const i = COUNTRIES.findIndex((f) => f.c === curCo().c);
  const n = COUNTRIES[i + d];
  if (n) pickCo(n.c, d);
}
(() => {
  let sx = 0, sy = 0, st = 0, on = false;
  document.addEventListener('touchstart', (e) => {
    on = !!(e.target.closest && e.target.closest('#menuBody')) && e.touches.length === 1 && !UI.q;
    if (!on) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now();
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!on) return;
    on = false;
    const p = e.changedTouches[0], dx = p.clientX - sx, dy = p.clientY - sy;
    if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8 && Date.now() - st < 800) coStep(dx < 0 ? 1 : -1);
  }, { passive: true });
})();

/* ---------- Cài đặt & tiện ích (trong trang Cá nhân) ---------- */
function toolsHtml() {
  const settings = `
    <div class="lbl">${t('Giao diện')}</div>
    <div class="opts">
      ${opt('theme', 'light', t('Sáng'), S.theme === 'light', 'sun')}
      ${opt('theme', 'dark', t('Tối'), S.theme === 'dark', 'moon')}
      ${opt('theme', 'system', t('Hệ thống'), S.theme === 'system', 'monitor')}
    </div>
    <div class="lbl" style="margin-top:14px">${t('Thông báo')}</div>
    <div class="notif-row" id="notifRow">${notifHtml()}</div>`;

  const fonts = `
    <div class="opts">${FONTS.map((f) => opt('font', f.k, esc(t(f.n)), S.font === f.k, '', `font-family:${esc(fontStack(f))}`)).join('')}</div>
    <div class="lbl" style="margin-top:14px">${t('Đổi cỡ chữ')}</div>
    <div class="fs-row">
      <button class="fs-btn" data-act="fs" data-v="-1" aria-label="${esc(t('Giảm cỡ chữ'))}">-A</button>
      <button class="fs-btn ${S.fontScale === 0 ? 'on' : ''}" data-act="fs" data-v="0">${t('Mặc định')}</button>
      <button class="fs-btn" data-act="fs" data-v="1" aria-label="${esc(t('Tăng cỡ chữ'))}">A+</button>
    </div>
    <div class="fs-val" id="fsVal">${fsText()}</div>`;

  const share = `
    <div class="share-grid">
      <button class="btn btn-red btn-sm" data-act="share">${ic('share')} ${t('Chia sẻ ngay')}</button>
      <button class="btn btn-ghost btn-sm" data-act="copylink">${ic('link')} ${t('Sao chép link')}</button>
    </div>
    ${acc('qr', 'qr', t('Mã QR code'), `<div class="qr-box"><canvas id="qrMini" data-act="qrfull" title="${esc(t('Nhấn để mở toàn màn hình'))}" aria-label="${esc(t('Mã QR của trang'))}"></canvas>
      <button class="btn btn-soft btn-sm" data-act="qrfull">${ic('qr')} ${t('Mở hình ảnh mã QR')}</button>
      <div class="qr-link">${esc(pageUrl())}</div></div>`, { sub: true, sub_t: t('Quét để mở trang trên máy khác') })}`;

  return `
    <section class="tools">
      <button class="acc acc-link" data-act="lc">
        <span class="acc-h"><span class="acc-ic">${ic('globe')}</span>
        <span class="acc-t">${t('Ngôn ngữ & tiền tệ')}<small>${esc(langInfo().n)} · ${esc(curSub())}</small></span>
        <span class="acc-chev r">${ic('right')}</span></span>
      </button>
      ${acc('settings', 'gear', t('Giao diện & thông báo'), settings, { sub_t: t('Sáng / Tối / Hệ thống') })}
      ${acc('font', 'type', t('Đổi phông chữ'), fonts, { sub_t: t('Phông chữ & cỡ chữ') })}
      ${acc('share', 'share', t('Chia sẻ'), share, { sub_t: t('Gửi trang & mã QR') })}
    </section>`;
}

/* ---------- Trang Tìm kiếm ---------- */
function vSearch() {
  const list = sortList(filterQ(MENU, UI.q));
  const sugg = MENU.slice().sort((a, b) => b.rating - a.rating).slice(0, 8);
  return `${topbar(t('Tìm kiếm'))}
  <div class="${pageCls()}">
    <form class="search search-pg" id="searchForm" role="search" autocomplete="off">
      <span class="search-ic">${ic('search')}</span>
      <input id="q" type="search" placeholder="${esc(t('Nhập tên món, gia vị…'))}" value="${esc(UI.q)}" enterkeyhint="search" aria-label="${esc(t('Tìm kiếm món ăn'))}">
      <button type="submit" class="search-btn">${t('Tìm kiếm')}</button>
    </form>
    <div class="sugg">
      <div class="lbl">${t('Gợi ý cho bạn')}</div>
      <div class="chips">${sugg.map((d) => `<button class="chip" data-act="sq" data-v="${esc(dName(d))}">${d.emoji} ${esc(dName(d))}</button>`).join('')}</div>
    </div>
    <section class="sec" id="menu">
      <div class="sec-h"><h2 class="big-h" id="menuHead">${t(UI.q.trim() ? 'Kết quả tìm kiếm' : 'Tất cả món')}</h2><span class="muted" id="menuCount">${t('{n} món', { n: list.length })}</span></div>
      <div id="sortBox">${list.length ? sortChips() : ''}</div>
      <div class="grid" id="grid">${gridHtml(list, UI.q)}</div>
    </section>
  </div>
  ${footer()}`;
}

/* ---------- Trang Cá nhân (thay cho Tài khoản – không cần đăng nhập) ---------- */
function vAccount() {
  const lv = levelInfo(), ls = streakOf(G().ld);
  const se = curShipper(), s = se ? shpOf(se) : null, f = curFlag();
  const delivered = S.orders.filter((o) => stageOf(o) === 3).length;
  const stat = (go, n, label) => `<button class="ac-st" data-go="${go}"><b>${numFmt(n)}</b><span>${label}</span></button>`;
  const ready = misReady();
  const rows = [['#/shippers', '🧺', t('Bộ sưu tập Shipper'), `${shpCount()}/${SHIPPERS.length}`],
    ['#/flags', '🏁', t('Bộ sưu tập quốc kỳ'), `${f ? `<span class="emj">${f.f}</span> ` : ''}${flgCount()}/${FLAGS.length}`],
    ['#/level', '⭐', t('Cấp độ'), t('Cấp {n}', { n: lv.lv })],
    ['#/streak', '🔥', t('Chuỗi ngày'), t('{n} ngày', { n: ls.cur })],
    ['#/missions', '🎯', t('Nhiệm vụ & thành tích'), ready ? `<span class="badge">${ready}</span>` : '']];
  return `${topbar(t('Cá nhân'))}
  <div class="${pageCls()}">
    <section class="acct me stg" id="gSum">
      <div class="ac-top">
        <button class="ac-av emj" data-go="#/shippers" aria-label="${esc(t('Bộ sưu tập Shipper'))}">${se || '😋'}</button>
        <div class="ac-who">
          <div class="ac-n">${esc(titleOf(lv.lv))}</div>
          <div class="ac-s">${s ? `${t('Shipper hiện tại')}: <b>${esc(shpName(s))}</b>` : t('Hoàn thành đơn đầu tiên để nhận Shipper')}</div>
        </div>
      </div>
      <button class="me-lv" data-go="#/level">
        <span class="me-lv-t"><b>${t('Cấp {n}', { n: lv.lv })}</b><span>${numFmt(lv.cur)} / ${numFmt(lv.need)} XP</span></span>
        ${bar(lv.pct)}
        <span class="me-chips"><span>🪙 ${numFmt(xuTotal())} ${t('Xu')}</span><span><span class="fire${ls.cur ? '' : ' off'}">🔥</span> ${t('{n} ngày', { n: ls.cur })}</span><span>${t('Tổng {n} XP', { n: numFmt(lv.total) })}</span></span>
      </button>
      <div class="ac-stats">
        ${stat('#/orders', S.orders.length, t('Đơn hàng'))}
        ${stat('#/orders', delivered, t('Đã giao'))}
        ${stat('#/cart', cartCount(), t('Trong giỏ'))}
        ${stat('#/recent', S.recent.filter((r) => byId(r.id)).length, t('Đã xem'))}
      </div>
    </section>
    <section class="gsum full stg" style="--d:40ms">
      <h2 class="gs-h">${t('Thành tích & bộ sưu tập')}</h2>
      <div class="gs-menu">${rows.map(([h, e, n, v]) => `<button class="gs-row" data-go="${h}"><span class="gs-re">${e}</span><span class="gs-rn">${n}</span><span class="gs-rv">${v}</span>${ic('right')}</button>`).join('')}</div>
    </section>
    <div class="sec-h" style="margin-top:22px"><h2>${t('Cài đặt & tiện ích')}</h2></div>
    ${toolsHtml()}
    ${supportHtml()}
    <section class="danger stg"><h2 class="gx-h">🗑️ ${t('Dữ liệu')}</h2>
      <p class="muted">${t('Dữ liệu được tự động lưu trên máy này. Xóa dữ liệu cần xác nhận và không thể hoàn tác.')}</p>
      <button class="btn btn-ghost danger-b" data-act="wipe">${ic('trash')} ${t('Xóa dữ liệu')}</button>
    </section>
  </div>
  ${footer()}`;
}

/* ---------- Thanh điều hướng dưới ---------- */
const NAV = [
  { h: '#/', icon: 'home', n: 'Trang chủ' },
  { h: '#/search', icon: 'search', n: 'Tìm kiếm' },
  { h: '#/cart', icon: 'cart', n: 'Giỏ hàng', badge: 'cart' },
  { h: '#/orders', icon: 'receipt', n: 'Đơn hàng', badge: 'act' },
  { h: '#/account', icon: 'user', n: 'Cá nhân' }
];
const NAV_ROOTS = NAV.map((x) => x.h);
function navTab(h) {
  if (h === '#/orders' || h.startsWith('#/order/')) return '#/orders';
  if (NAV_ROOTS.includes(h)) return h;
  if (h === '#/recent') return '#/';
  if (['#/shippers', '#/flags', '#/level', '#/streak', '#/missions', '#/guide', '#/privacy', '#/terms'].includes(h)) return '#/account';
  return '';
}
const navHidden = (h) => h.startsWith('#/dish/') || h === '#/checkout';
let navKey = '';
function renderNav(h) {
  let nav = $('#bnav');
  if (!nav) { nav = document.createElement('nav'); nav.id = 'bnav'; nav.className = 'bnav'; document.body.appendChild(nav); }
  const hide = navHidden(h), cur = navTab(h);
  document.body.classList.toggle('has-nav', !hide);
  nav.hidden = hide;
  const key = L() + '|' + cur + '|' + hide;
  if (key === navKey) return;
  navKey = key;
  const n = cartCount(), a = activeOrders().length;
  nav.setAttribute('aria-label', t('Điều hướng chính'));
  nav.innerHTML = NAV.map((x) => {
    const on = cur === x.h;
    const badge = x.badge === 'cart' ? `<span class="badge ${n ? '' : 'hide'}" data-cartn>${n > 99 ? '99+' : n}</span>`
      : x.badge === 'act' ? `<span class="badge ${a ? '' : 'hide'}" data-actn>${a}</span>` : '';
    return `<button class="bn ${on ? 'on' : ''}" data-act="nav" data-v="${x.h}" ${on ? 'aria-current="page"' : ''}>
      <span class="bn-ic">${ic(x.icon)}${badge}</span><span class="bn-t">${t(x.n)}</span></button>`;
  }).join('');
}


/* ---------- Trang Xem gần đây ---------- */
function vRecent() {
  const list = S.recent.filter((r) => byId(r.id));
  const body = list.length
    ? `<div class="list">${list.map((r, i) => { const d = byId(r.id); return `
        <div class="rrow stg" style="--d:${Math.min(i, 12) * 40}ms" data-go="#/dish/${d.id}" role="link" tabindex="0">
          ${ph(d)}
          <div style="min-width:0"><div class="rr-n">${esc(dName(d))}</div>
            <div class="rr-m"><span>${ic('star', 'fill')} <b style="color:var(--text)">${fmtRating(d.rating)}</b></span>${stars(d.rating)}<span class="price" style="font-size:.9rem">${fmt(d.price)}</span></div>
            <div class="rr-m">${ic('clock')} <span>${t('Đã xem {t}', { t: `<span data-ago="${r.t}">${ago(r.t)}</span>` })}</span></div>
          </div>
          ${ic('right')}
        </div>`; }).join('')}</div>
      <div style="display:flex;justify-content:center;margin-top:18px"><button class="btn btn-soft btn-sm" data-act="r-clear">${ic('trash')} ${t('Xóa lịch sử xem')}</button></div>`
    : emptyBox('👀', t('Chưa xem món nào'), t('Các món bạn đã xem sẽ hiện ở đây kèm thời gian xem.'), `<button class="btn btn-red" data-go="#/">${ic('home')} ${t('Khám phá món ngon')}</button>`);
  return `${topbar(t('Xem gần đây'))}
  <div class="${pageCls()}">
    <div class="sec" style="margin-top:18px"><div class="sec-h"><h2 class="big-h">${t('Xem gần đây')}</h2><span class="muted">${t('{n} món', { n: list.length })}</span></div>${body}</div>
  </div>${footer()}`;
}
function addRecent(id) {
  S.recent = S.recent.filter((r) => r.id !== id);
  S.recent.unshift({ id, t: now() });
  S.recent = S.recent.slice(0, 40);
  save();
}

/* ---------- Trang chi tiết món ---------- */
const VIEWS = [
  { s: 1, o: '50% 50%' }, { s: 1.6, o: '25% 30%' }, { s: 1.6, o: '75% 65%' }, { s: 2.1, o: '50% 80%' }
];
const viewStyle = (v) => `transform:scale(${v.s});transform-origin:${v.o}`;

function selTotal() {
  const s = UI.sel;
  return unitPrice({ id: s.id, giavi: s.giavi, ankem: s.ankem }) * s.qty;
}
function optGroup(g, title, items, chosen) {
  return `<div class="og">
    <div class="og-h">${title} <small>${t('(chọn nhiều được)')}</small></div>
    <div class="choices" data-group="${g}">
      <button class="choice ${chosen.length ? '' : 'on'}" data-act="opt" data-g="${g}" data-v="-1">
        <span class="tick">${ic('check')}</span><span class="c-n">${t('Không có')}</span><span class="c-p">${fmt(0)}</span>
      </button>
      ${items.map((o, i) => `<button class="choice ${chosen.includes(i) ? 'on' : ''}" data-act="opt" data-g="${g}" data-v="${i}">
        <span class="tick">${ic('check')}</span><span class="c-n">${esc(oName(o[0]))}</span><span class="c-p">+${fmt(o[1])}</span>
      </button>`).join('')}
    </div>
  </div>`;
}
function vDish(id) {
  const d = byId(id);
  if (!d) return vNotFound();
  if (!UI.sel || UI.sel.id !== d.id) UI.sel = { id: d.id, giavi: [], ankem: [], qty: 1, view: 0 };
  const s = UI.sel;
  return `${topbar(dName(d))}
  <div class="${pageCls()} detail">
    <div class="gallery">
      <div class="g-main ph" data-e="${d.emoji}">${img(d, `id="gMain" style="${viewStyle(VIEWS[s.view])}" loading="eager"`)}</div>
      <div class="thumbs">${VIEWS.map((v, i) => `
        <button class="thumb ph ${i === s.view ? 'on' : ''}" data-e="${d.emoji}" data-act="thumb" data-v="${i}" aria-label="${esc(t('Ảnh {n}', { n: i + 1 }))}">
          ${img(d, `style="${viewStyle(v)}"`)}
        </button>`).join('')}</div>
    </div>
    <div class="info">
      <h1 class="d-name">${esc(dName(d))}</h1>
      <div class="d-rate">${ic('star', 'fill')}<b>${fmtRating(d.rating)}</b>${stars(d.rating)}<span class="muted">${t('Đánh giá')}</span></div>
      <div class="d-price">${fmt(d.price)}</div>
      <p class="d-desc">${esc(dDesc(d))}</p>
      ${optGroup('giavi', t('Gia vị') + ':', d.giavi, s.giavi)}
      ${optGroup('ankem', t('Ăn kèm') + ':', d.ankem, s.ankem)}
      <div class="qty-row"><span>${t('Số lượng')}</span>
        <div class="stepper"><button data-act="qty" data-v="-1" aria-label="${esc(t('Giảm'))}">${ic('minus')}</button><output id="dQty">${s.qty}</output><button data-act="qty" data-v="1" aria-label="${esc(t('Tăng'))}">${ic('plus')}</button></div>
      </div>
      <div class="buybar">
        <div class="bb-total"><small>${t('Tạm tính')}</small><b id="dTotal">${fmt(selTotal())}</b></div>
        <button class="btn btn-ghost" data-act="addcart">${ic('cartPlus')} ${t('Thêm vào Giỏ hàng')}</button>
        <button class="btn btn-red" data-act="buynow">${t('Mua ngay')}</button>
      </div>
    </div>
  </div>${footer()}`;
}
function refreshDetail() {
  const s = UI.sel;
  if (!s) return;
  ['giavi', 'ankem'].forEach((g) => {
    $$(`.choices[data-group="${g}"] .choice`).forEach((b) => {
      const v = Number(b.dataset.v);
      b.classList.toggle('on', v < 0 ? s[g].length === 0 : s[g].includes(v));
    });
  });
  const q = $('#dQty'); if (q) q.textContent = s.qty;
  const t = $('#dTotal'); if (t) t.textContent = fmt(selTotal());
  const m = $('#gMain'); if (m) m.style.cssText = viewStyle(VIEWS[s.view]);
  $$('.thumb').forEach((b) => b.classList.toggle('on', Number(b.dataset.v) === s.view));
}
function vNotFound() {
  return `${topbar(t('Không tìm thấy'))}<div class="${pageCls()}">${emptyBox('🤔', t('Không tìm thấy trang'), t('Trang bạn mở không tồn tại hoặc đã bị xoá.'), `<button class="btn btn-red" data-go="#/">${ic('home')} ${t('Về trang chủ')}</button>`)}</div>${footer()}`;
}

function addToCart(id, giavi, ankem, qty) {
  const key = lineKey(id, giavi, ankem);
  const ex = S.cart.find((l) => l.key === key);
  if (ex) ex.qty = clamp(ex.qty + qty, 1, 99);
  else S.cart.unshift({ key, id: Number(id), giavi: [...giavi].sort((a, b) => a - b), ankem: [...ankem].sort((a, b) => a - b), qty: clamp(qty, 1, 99), checked: false, added: now() });
  save();
  updateBadges(true);
}

/* ---------- Giỏ hàng ---------- */
function vCart() {
  const n = cartCount();
  if (!S.cart.length) {
    return `${topbar(t('Giỏ hàng ({n})', { n: 0 }), { noCart: true })}<div class="${pageCls()}">${emptyBox('🛒', t('Giỏ hàng đang trống'), t('Thêm vài món ngon vào giỏ rồi quay lại đây nhé!'), `<button class="btn btn-red" data-go="#/">${ic('home')} ${t('Khám phá món ngon')}</button>`)}</div>${footer()}`;
  }
  const sel = S.cart.filter((l) => l.checked);
  const all = sel.length === S.cart.length;
  const total = sel.reduce((a, l) => a + unitPrice(l) * l.qty, 0);
  const selQty = sel.reduce((a, l) => a + l.qty, 0);
  return `${topbar(t('Giỏ hàng ({n})', { n }), { noCart: true })}
  <div class="${pageCls()}">
    <div class="list">${S.cart.map((l, i) => { const d = byId(l.id); return `
      <div class="citem stg ${l.checked ? 'sel' : ''}" style="--d:${Math.min(i, 10) * 40}ms">
        <button class="chk-btn" data-act="c-check" data-v="${esc(l.key)}" aria-label="${esc(t('Chọn món'))}"><span class="chk ${l.checked ? 'on' : ''}">${ic('check')}</span></button>
        ${ph(d, '', `data-go="#/dish/${d.id}"`)}
        <div class="ci-b">
          <div class="ci-n" data-go="#/dish/${d.id}">${esc(dName(d))}</div>
          <div class="ci-o">${esc(optText(l))}</div>
          <div class="ci-f">
            <span class="price">${fmt(unitPrice(l))}</span>
            <div class="ci-act">
              <div class="stepper sm"><button data-act="c-qty" data-k="${esc(l.key)}" data-v="-1" aria-label="${esc(t('Giảm'))}">${ic('minus')}</button><output>${l.qty}</output><button data-act="c-qty" data-k="${esc(l.key)}" data-v="1" aria-label="${esc(t('Tăng'))}">${ic('plus')}</button></div>
              <button class="icon-btn" data-act="c-del" data-v="${esc(l.key)}" aria-label="${esc(t('Xóa món'))}">${ic('trash')}</button>
            </div>
          </div>
        </div>
      </div>`; }).join('')}</div>
    <div class="cartbar">
      <button class="chk-all" data-act="c-all"><span class="chk ${all ? 'on' : ''}">${ic('check')}</span> ${t('Tất cả')}</button>
      <div class="cb-total"><small>${t('Tổng cộng')}</small><b>${fmt(total)}</b></div>
      <button class="btn btn-red" data-act="c-buy">${t('Mua hàng ({n})', { n: selQty })}</button>
    </div>
  </div>${footer()}`;
}

/* ---------- Thanh toán ---------- */
function coItems() {
  return (S.checkout && Array.isArray(S.checkout.items) ? S.checkout.items : []).filter((l) => byId(l.id) && l.qty > 0);
}
function vCheckout() {
  const items = coItems();
  if (!items.length) {
    return `${topbar(t('Thanh toán'))}<div class="${pageCls()}">${emptyBox('🧾', t('Chưa có món để thanh toán'), t('Hãy chọn món trong giỏ hàng hoặc bấm “Mua ngay” ở một món bất kỳ.'), `<button class="btn btn-red" data-go="#/cart">${ic('cart')} ${t('Tới giỏ hàng')}</button>`)}</div>${footer()}`;
  }
  const pay = S.checkout.pay || 'cod';
  const sub = items.reduce((a, l) => a + unitPrice(l) * l.qty, 0);
  const qty = items.reduce((a, l) => a + l.qty, 0);
  return `${topbar(t('Thanh toán'))}
  <div class="${pageCls()}">
    <div class="co-grid">
      <div class="stack" style="padding-top:0">
        <div class="box addr stg">
          <div class="addr-ic">${ic('pin')}</div>
          <div><div class="addr-t">${t('Địa chỉ Giao hàng')}:</div><div class="addr-v">${t('Nhà mình')} 🏠</div>
          <div class="addr-n">${t('Địa chỉ tượng trưng – trang không dùng địa chỉ thật của bạn hay của bất kỳ ai.')}</div></div>
        </div>
        <div class="box stg" style="--d:60ms">
          <div class="box-h">${ic('receipt')} ${t('Món đã chọn ({n})', { n: qty })}</div>
          ${items.map((l) => { const d = byId(l.id); return `
            <div class="oitem">${ph(d)}
              <div style="min-width:0"><div class="oi-n">${esc(dName(d))}</div><div class="oi-o">${esc(optText(l))}</div></div>
              <div class="oi-r"><span class="price">${fmt(unitPrice(l))}</span><span class="oi-q">x${l.qty}</span></div>
            </div>`; }).join('')}
        </div>
        <div class="box stg" style="--d:120ms">
          <div class="box-h">${ic('wallet')} ${t('Phương thức thanh toán')}</div>
          <div class="pays">${PAYS.map((p) => opt('pay', p.k, esc(t(p.n)), p.k === pay, p.icon)).join('')}</div>
        </div>
      </div>
      <div class="co-side">
        <div class="box stg" style="--d:160ms">
          <div class="sum">
            <div class="sum-r"><span>${t('Tạm tính ({n} món)', { n: qty })}</span><b>${fmt(sub)}</b></div>
            <div class="sum-r"><span>${t('Phí giao hàng')}</span><b class="free">${t('Miễn phí')}</b></div>
            <div class="sum-r"><span>${t('Giảm giá')}</span><b>${fmt(0)}</b></div>
            <div class="sum-r tot"><span>${t('Tổng cộng')}</span><b>${fmt(sub)}</b></div>
          </div>
        </div>
        <div class="cartbar" style="margin-top:0">
          <div class="cb-total" style="text-align:left"><small>${t('Tổng cộng')}</small><b>${fmt(sub)}</b></div>
          <button class="btn btn-red" data-act="place" style="flex:1">${ic('check')} ${t('Đặt hàng')}</button>
        </div>
      </div>
    </div>
  </div>${footer()}`;
}
function saveDraft() {
  const c = S.checkout;
  if (!c || !coItems().length) return;
  const items = clone(coItems());
  const sig = (arr) => arr.map((l) => lineKey(l.id, l.giavi || [], l.ankem || []) + 'x' + l.qty).sort().join('|');
  const me = sig(items);
  S.drafts = S.drafts.filter((d) => d.id === c.sid || sig(d.items) !== me);
  const ex = S.drafts.find((d) => d.id === c.sid);
  if (ex) { ex.items = items; ex.pay = c.pay; ex.updated = now(); }
  else S.drafts.unshift({ id: c.sid, items, pay: c.pay || 'cod', source: c.source, created: now(), updated: now() });
  S.drafts = S.drafts.slice(0, 30);
  save();
}
function placeOrder() {
  const items = coItems();
  if (!items.length) return;
  const c = S.checkout;
  const snap = items.map((l) => { const d = byId(l.id); return { id: d.id, name: d.name, img: d.img, emoji: d.emoji, unit: unitPrice(l), qty: l.qty, opts: optText(l), gv: (l.giavi || []).slice(), ak: (l.ankem || []).slice() }; });
  const total = snap.reduce((a, l) => a + l.unit * l.qty, 0);
  let code;
  do { code = '1277-' + rndStr(4) + '-' + rndStr(4); } while (S.orders.some((o) => o.code === code));
  const d1 = rand(12, 25) * 1000, d2 = rand(25, 45) * 1000, d3 = rand(100, 200) * 1000;
  const order = { code, items: snap, total, pay: c.pay || 'cod', created: now(), t1: d1, t2: d1 + d2, t3: d1 + d2 + d3, seed: rand(1, 2147483646), notified: false, rider: curShipper() || '' };
  S.orders.unshift(order);
  if (c.source === 'cart') {
    const keys = new Set(items.map((l) => l.key));
    S.cart = S.cart.filter((l) => !keys.has(l.key));
  }
  S.drafts = S.drafts.filter((d) => d.id !== c.sid);
  S.checkout = null;
  save();
  updateBadges();
  syncSwData();
  askNotif().then(() => schedulePush(order));
  go('#/order/' + code, { replace: true });
  toast(t('Đặt hàng thành công! Đang chờ quán xác nhận…'));
}

/* ---------- Trang Đơn hàng ---------- */
const TABS = [
  { k: 'coming', n: 'Đang đến', icon: 'bike' },
  { k: 'deals', n: 'Deal đã mua', icon: 'tag' },
  { k: 'history', n: 'Lịch sử', icon: 'clock' },
  { k: 'drafts', n: 'Đơn nháp', icon: 'draft' }
];
/* Gia vị / ăn kèm của món trong đơn (đơn mới dịch được theo ngôn ngữ) */
function itOpts(it) {
  const d = byId(it.id);
  if (d && Array.isArray(it.gv) && Array.isArray(it.ak)) return optText({ id: it.id, giavi: it.gv, ankem: it.ak });
  /* Đơn đặt trước khi có đa ngôn ngữ: đọc lại tên gia vị đã lưu để dịch */
  const m = d && /^Gia vị: (.*) • Ăn kèm: (.*)$/.exec(it.opts || '');
  if (!m) return it.opts || '';
  const pick = (list, seg) => (seg === 'Không có' ? [] : list.map((o, i) => ((', ' + seg + ', ').includes(', ' + o[0] + ', ') ? i : -1)).filter((i) => i >= 0));
  return optText({ id: it.id, giavi: pick(d.giavi, m[1]), ankem: pick(d.ankem, m[2]) });
}
const payLbl = () => (L() === 'vi' ? 'Thanh toán' : t('Phương thức thanh toán'));
const moreText = (n) => (n > 0 ? t('và {n} món khác', { n }) : '');
function dealsList() {
  const map = new Map();
  S.orders.filter((o) => stageOf(o) === 3).forEach((o) => o.items.forEach((it) => {
    const m = map.get(it.id) || { id: it.id, qty: 0, last: 0, spent: 0 };
    m.qty += it.qty; m.spent += it.unit * it.qty; m.last = Math.max(m.last, o.created + o.t3);
    map.set(it.id, m);
  }));
  return [...map.values()].filter((m) => byId(m.id)).sort((a, b) => b.last - a.last);
}
function orderCard(o, i) {
  const st = stageOf(o);
  const first = o.items[0] || {};
  const more = o.items.length - 1;
  const qty = o.items.reduce((a, l) => a + l.qty, 0);
  const d = byId(first.id) || { emoji: first.emoji || '🍜', img: first.img, name: first.name };
  return `<div class="ocard stg" style="--d:${Math.min(i, 10) * 40}ms" data-go="#/order/${o.code}" role="link" tabindex="0">
    <div class="oc-top">
      <span class="oc-code">${ic('receipt')} #${esc(o.code)}</span>
      <span class="st ${st === 3 ? 'done' : ''}" data-stl="${o.code}">${ic(STAGES[st].icon)} ${t(STAGES[st].t)}</span>
    </div>
    <div class="oc-mid">${ph(d)}
      <div style="min-width:0"><div class="oi-n">${esc(itName(first))}${more > 0 ? ` <span class="muted" style="font-weight:600">${moreText(more)}</span>` : ''}</div>
      <div class="oi-o">${t('{n} món', { n: qty })} • ${esc(payName(o.pay))}</div></div>
    </div>
    <div class="oc-bot">
      <span>${st < 3 ? `${ic('clock')} <span>${t('Giao tới sau {t}', { t: `<span class="cd" data-cd="${o.code}">${mmss(o.created + o.t3 - now())}</span>` })}</span>` : `${ic('checkc')} ${dateTime(o.created + o.t3)}`}</span>
      <span>${t('Tổng')}: <b>${fmt(o.total)}</b></span>
    </div>
  </div>`;
}
function vOrders() {
  const tab = TABS.some((x) => x.k === S.ordersTab) ? S.ordersTab : 'coming';
  const coming = activeOrders();
  const hist = S.orders.filter((o) => stageOf(o) === 3);
  const deals = dealsList();
  const counts = { coming: coming.length, deals: deals.length, history: hist.length, drafts: S.drafts.length };
  let body = '';
  if (tab === 'coming') {
    body = coming.length ? coming.map(orderCard).join('')
      : emptyBox('🛵', t('Không có đơn nào đang đến'), t('Đặt một món ngon để xem tài xế chạy tới Nhà mình nhé!'), `<button class="btn btn-red" data-go="#/">${ic('home')} ${t('Đặt món ngay')}</button>`);
  } else if (tab === 'history') {
    body = hist.length ? hist.map(orderCard).join('')
      : emptyBox('📜', t('Chưa có lịch sử'), t('Các đơn đã giao thành công sẽ được lưu ở đây.'));
  } else if (tab === 'deals') {
    body = deals.length ? deals.map((m, i) => { const d = byId(m.id); return `
      <div class="ocard stg" style="--d:${Math.min(i, 10) * 40}ms; cursor:default">
        <div class="oc-mid">${ph(d, '', `data-go="#/dish/${d.id}" style="cursor:pointer"`)}
          <div style="min-width:0"><div class="oi-n">${esc(dName(d))}</div>
          <div class="oi-o">${t('Đã mua {q} phần • Lần gần nhất {t}', { q: m.qty, t: ago(m.last) })}</div>
          <div class="stars-row">${stars(d.rating)} <b>${fmtRating(d.rating)}</b></div></div>
        </div>
        <div class="oc-bot"><span>${t('Đã chi (ảo)')}: <b>${fmt(m.spent)}</b></span>
          <button class="btn btn-red btn-sm" data-go="#/dish/${d.id}">${ic('refresh')} ${t('Mua lại')}</button></div>
      </div>`; }).join('')
      : emptyBox('🏷️', t('Chưa có deal nào'), t('Món bạn đã nhận sẽ hiện ở đây để mua lại thật nhanh.'));
  } else {
    body = S.drafts.length ? S.drafts.map((dr, i) => {
      const items = dr.items.filter((l) => byId(l.id));
      const first = items[0] ? byId(items[0].id) : MENU[0];
      const total = items.reduce((a, l) => a + unitPrice(l) * l.qty, 0);
      const qty = items.reduce((a, l) => a + l.qty, 0);
      return `<div class="ocard stg" style="--d:${Math.min(i, 10) * 40}ms; cursor:default">
        <div class="oc-top"><span class="oc-code">${ic('draft')} ${t('Đơn nháp')}</span><span class="st draft">${ic('clock')} <span data-ago="${dr.updated}">${ago(dr.updated)}</span></span></div>
        <div class="oc-mid">${ph(first)}
          <div style="min-width:0"><div class="oi-n">${esc(dName(first))}${items.length > 1 ? ` <span class="muted" style="font-weight:600">${moreText(items.length - 1)}</span>` : ''}</div>
          <div class="oi-o">${t('{n} món', { n: qty })} • ${t('Tổng')} ${fmt(total)}</div></div>
        </div>
        <div class="oc-bot"><span></span><div class="oc-acts">
          <button class="btn btn-soft btn-sm" data-act="draft-del" data-v="${esc(dr.id)}">${ic('trash')} ${t('Xóa')}</button>
          <button class="btn btn-red btn-sm" data-act="draft-go" data-v="${esc(dr.id)}">${t('Tiếp tục thanh toán')}</button>
        </div></div>
      </div>`; }).join('')
      : emptyBox('📝', t('Không có đơn nháp'), t('Khi bạn vào trang Thanh toán mà chưa đặt hàng, đơn sẽ được lưu nháp ở đây.'));
  }
  return `${topbar(t('Đơn hàng'))}
  <div class="${pageCls()}">
    <div class="sec" style="margin-top:18px"><h2 class="big-h" style="font-size:1.8rem">🧾 ${t('Đơn hàng')}</h2></div>
    <div class="tabs" role="tablist">${TABS.map((tb) => `
      <button class="tab ${tb.k === tab ? 'on' : ''}" data-act="tab" data-v="${tb.k}" role="tab" aria-selected="${tb.k === tab}">${ic(tb.icon)} ${t(tb.n)} <span class="n">${counts[tb.k]}</span></button>`).join('')}
    </div>
    <div class="list">${body}</div>
  </div>${footer()}`;
}

/* ---------- Theo dõi đơn hàng ---------- */
function stepsHtml(st) {
  return `<div class="steps">${STAGES.map((s, i) => `
    <div class="step ${i === 3 ? 'fin' : ''} ${i < st || st === 3 ? 'done' : ''} ${i === st && st < 3 ? 'cur' : ''}">
      <span class="s-ic">${ic(s.icon)}</span><span>${t(s.t)}</span>
    </div>`).join('')}</div>`;
}
function vTrack(code) {
  const o = S.orders.find((x) => x.code === code);
  if (!o) return vNotFound();
  const st = stageOf(o);
  UI.trackStage = st;
  const done = st === 3;
  const qty = o.items.reduce((a, l) => a + l.qty, 0);
  return `${topbar(t('Theo dõi đơn hàng'))}
  <div class="${pageCls()}">
    <div class="stack">
      <div class="trk-hero stg">
        <div class="trk-ic ${done ? 'ok' : 'spin-ring'}">${ic(done ? 'check' : STAGES[st].icon)}</div>
        <div class="trk-t ${done ? 'ok' : ''}">${t(STAGES[st].t)}</div>
        <div class="trk-s">${t(STAGES[st].s)}</div>
        ${done ? `<div class="trk-s">${t('Đã giao lúc {t}', { t: dateTime(o.created + o.t3) })}</div>`
               : `<div class="trk-s">${t('Thời gian giao tới nhà còn')}</div><div class="trk-cd" id="trkCd">${mmss(o.created + o.t3 - now())}</div>`}
        <div class="code-chip">#${esc(o.code)}<button data-act="o-code" data-v="${esc(o.code)}" aria-label="${esc(t('Sao chép mã đơn'))}">${ic('copy')}</button></div>
      </div>
      ${stepsHtml(st)}
      <div class="trk-grid">
        <div class="map-box stg" style="--d:80ms">
          <canvas id="mapCv" aria-label="${esc(t('Bản đồ đường đi của tài xế'))}"></canvas>
          <div class="map-chip" id="mapChip">${mapChipText(o)}</div>
          <div class="map-legend"><span>🍜 ${t('Quán 1277')}</span><span>${esc(o.rider || '🛵')} ${t('Tài xế')}</span><span>🏠 ${t('Nhà mình')}</span></div>
        </div>
        <div class="stack" style="padding-top:0">
          <div class="box stg" style="--d:120ms">
            <div class="box-h">${ic('receipt')} ${t('Chi tiết đơn ({n} món)', { n: qty })}</div>
            ${o.items.map((it) => { const d = byId(it.id) || { emoji: it.emoji || '🍜', img: it.img, name: it.name }; return `
              <div class="oitem">${ph(d)}
                <div style="min-width:0"><div class="oi-n">${esc(itName(it))}</div><div class="oi-o">${esc(itOpts(it))}</div></div>
                <div class="oi-r"><span class="price">${fmt(it.unit)}</span><span class="oi-q">x${it.qty}</span></div>
              </div>`; }).join('')}
            <div class="sum" style="margin-top:10px">
              <div class="sum-r"><span>${ic('pin')} ${t('Địa chỉ')}</span><b>${t('Nhà mình')}</b></div>
              <div class="sum-r"><span>${payLbl()}</span><b>${esc(payName(o.pay))}</b></div>
              <div class="sum-r"><span>${t('Đặt lúc')}</span><b>${dateTime(o.created)}</b></div>
              <div class="sum-r tot"><span>${t('Tổng cộng')}</span><b>${fmt(o.total)}</b></div>
            </div>
          </div>
          ${done ? `<div class="acts">
            <button class="btn btn-red" data-act="o-share" data-v="${esc(o.code)}">${ic('share')} ${t('Chia sẻ')}</button>
            <button class="btn btn-ghost" data-act="o-copy" data-v="${esc(o.code)}">${ic('copy')} ${t('Sao chép đơn hàng')}</button>
            <button class="btn btn-soft" data-act="o-again" data-v="${esc(o.code)}">${ic('refresh')} ${t('Đặt lại')}</button>
          </div>` : `<div class="acts"><button class="btn btn-soft" data-act="o-copy" data-v="${esc(o.code)}">${ic('copy')} ${t('Sao chép đơn hàng')}</button></div>`}
        </div>
      </div>
    </div>
  </div>${footer()}`;
}
function mapChipText(o) {
  const st = stageOf(o);
  if (st === 0) return '🍜 ' + t('Quán đang xác nhận đơn…');
  if (st === 1) return '👨‍🍳 ' + t('Đang nấu – tài xế chờ lấy món');
  if (st === 2) return (o.rider || '🛵') + ' ' + t('Đang giao • còn {t}', { t: mmss(o.created + o.t3 - now()) });
  return '✅ ' + t('Đã tới Nhà mình');
}
function orderText(o) {
  const st = stageOf(o);
  const lines = [
    `🧾 ${BRAND} – ${t('Đơn hàng #{c}', { c: o.code })}`,
    st === 3 ? '✅ ' + t('Đã giao hàng thành công') : `⏳ ${t(STAGES[st].t)}`,
    `🕒 ${t('Đặt lúc')}: ${dateTime(o.created)}`,
    `📍 ${t('Địa chỉ')}: ${t('Nhà mình')}`,
    ...o.items.map((it) => `• ${itName(it)} x${it.qty} – ${fmt(it.unit * it.qty)}\n   (${itOpts(it)})`),
    `💳 ${payLbl()}: ${payName(o.pay)}`,
    `💰 ${t('Tổng cộng')}: ${fmt(o.total)}`,
    `(${t('Đơn hàng ảo – chỉ vui, không giao thật 😄')})`,
    `👉 ${pageUrl()}`
  ];
  return lines.join('\n');
}

/* ---------- Bản đồ thành phố (vẽ bằng canvas, chạy offline) ---------- */
const MapView = (() => {
  let raf = 0, cv = null, order = null, city = null, layer = null, lw = 0, lh = 0, ldark = null;
  const STREETS = ['Đ. Hoa Phượng', 'Đ. Hoa Sữa', 'Đ. Bằng Lăng', 'Đ. Hoa Mai', 'Đ. Cây Me', 'Đ. Hàng Phở', 'Đ. Bánh Mì', 'Đ. Gió Mát', 'Đ. Sông Xanh', 'Đ. Nắng Vàng'];

  function rng(seed) {
    let a = seed >>> 0;
    return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function gen(seed) {
    const r = rng(seed);
    const nx = 7, ny = 7;
    const river = 2 + Math.floor(r() * 2); /* hàng ô có sông */
    const cols = [0, 1, 2, 3, 4, 5, 6].sort(() => r() - 0.5);
    const bridges = cols.slice(0, 2);
    const cells = [];
    for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
      if (j === river) { cells.push({ i, j, t: 'water' }); continue; }
      const t = r() < 0.17 ? 'park' : 'build';
      const b = [];
      if (t === 'build') {
        const n = 2 + Math.floor(r() * 3);
        const split = r() < 0.5;
        for (let k = 0; k < n; k++) {
          const w = 1 / n;
          b.push(split ? { x: k * w + 0.04, y: 0.06 + r() * 0.1, w: w - 0.08, h: 0.55 + r() * 0.3, c: Math.floor(r() * 6), hgt: 2 + r() * 5 }
                       : { x: 0.06 + r() * 0.1, y: k * w + 0.04, w: 0.55 + r() * 0.3, h: w - 0.08, c: Math.floor(r() * 6), hgt: 2 + r() * 5 });
        }
      }
      const trees = [];
      if (t === 'park') for (let k = 0; k < 6; k++) trees.push({ x: 0.15 + r() * 0.7, y: 0.15 + r() * 0.7, s: 0.6 + r() * 0.5 });
      cells.push({ i, j, t, b, trees, pond: t === 'park' && r() < 0.5 });
    }
    const hasV = (i, j) => j !== river || bridges.includes(i); /* cạnh dọc (i,j)-(i,j+1) */
    const majorRow = r() < 0.5 ? 0 : ny - 1, majorCol = 1 + Math.floor(r() * (nx - 2));
    /* Quán ở phía trên sông, nhà ở phía dưới (hoặc ngược lại) */
    const flip = r() < 0.5;
    const top = { x: Math.floor(r() * nx), y: Math.floor(r() * (river + 1)) };
    const bot = { x: Math.floor(r() * nx), y: river + 1 + Math.floor(r() * (ny - river - 1)) };
    if (Math.abs(top.x - bot.x) < 2) bot.x = (top.x + 3 + Math.floor(r() * 2)) % nx;
    const shop = flip ? bot : top, home = flip ? top : bot;
    /* Tìm đường ngắn, ít rẽ (Dijkstra) — chỉ đi trên đường, không xuyên nhà */
    const id = (x, y, d) => ((y * nx + x) * 5) + d;
    const dist = new Map(), prev = new Map(), done = new Set();
    const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const start = id(shop.x, shop.y, 4);
    dist.set(start, 0);
    let endKey = null;
    while (true) {
      let best = null, bd = Infinity;
      dist.forEach((v, k) => { if (!done.has(k) && v < bd) { bd = v; best = k; } });
      if (best === null) break;
      done.add(best);
      const d = best % 5, node = (best - d) / 5, x = node % nx, y = (node - x) / nx;
      if (x === home.x && y === home.y) { endKey = best; break; }
      DIRS.forEach(([dx, dy], nd) => {
        const X = x + dx, Y = y + dy;
        if (X < 0 || Y < 0 || X >= nx || Y >= ny) return;
        if (dy !== 0 && !hasV(x, Math.min(y, Y))) return;
        const k = id(X, Y, nd), c = bd + 1 + (d !== 4 && d !== nd ? 0.6 : 0);
        if (c < (dist.has(k) ? dist.get(k) : Infinity)) { dist.set(k, c); prev.set(k, best); }
      });
    }
    let path = [];
    for (let k = endKey; k != null; k = prev.get(k)) { const d = k % 5, n = (k - d) / 5; path.unshift([n % nx, (n - n % nx) / nx]); if (k === start) break; }
    if (path.length < 2) path = [[shop.x, shop.y], [home.x, home.y]];
    const names = STREETS.slice().sort(() => r() - 0.5);
    return { nx, ny, river, bridges, cells, hasV, majorRow, majorCol, shop, home, path, names };
  }

  const PAL = {
    light: { land: '#eef0e4', block: '#e4e2d6', road: '#ffffff', casing: '#d3d6da', major: '#ffe6a0', majorCase: '#efc65a', water: '#9fd3f5', water2: '#7cc0ee', park: '#bfe3a5', tree: '#6fbf5a', tree2: '#4e9f43', label: '#7b6f66', roofs: ['#f6c9b4', '#f3d9a4', '#cfe0f5', '#e7cfe9', '#d9e8c9', '#f1c6c6'], shadow: 'rgba(80,60,40,.18)', route: '#e53935' },
    dark: { land: '#1a1f1c', block: '#232823', road: '#3b4249', casing: '#2a3036', major: '#6b5a2c', majorCase: '#544622', water: '#1f4a6b', water2: '#2a5f86', park: '#24402a', tree: '#2f6b3a', tree2: '#235530', label: '#a89c92', roofs: ['#5b3d33', '#5a4b2e', '#2f4258', '#4b3650', '#3b4a31', '#55302f'], shadow: 'rgba(0,0,0,.4)', route: '#ff5449' }
  };

  function geo(W, H) {
    const pad = Math.max(22, W * 0.05);
    const padT = Math.max(50, H * 0.12);
    const rw = clamp(W / 42, 8, 15);
    const X = (i) => pad + i * (W - 2 * pad) / (city.nx - 1);
    const Y = (j) => padT + j * (H - padT - pad) / (city.ny - 1);
    return { pad, rw, X, Y };
  }
  function drawStatic(W, H, dark) {
    const P = dark ? PAL.dark : PAL.light;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    layer = document.createElement('canvas');
    layer.width = Math.round(W * dpr); layer.height = Math.round(H * dpr);
    const c = layer.getContext('2d');
    c.scale(dpr, dpr);
    const { rw, X, Y } = geo(W, H);
    c.fillStyle = P.land; c.fillRect(0, 0, W, H);
    /* Sông */
    const ry1 = Y(city.river) + rw * 0.9, ry2 = Y(city.river + 1) - rw * 0.9;
    const gr = c.createLinearGradient(0, ry1, 0, ry2);
    gr.addColorStop(0, P.water2); gr.addColorStop(0.5, P.water); gr.addColorStop(1, P.water2);
    c.fillStyle = gr; c.fillRect(0, ry1, W, ry2 - ry1);
    /* Ô phố */
    city.cells.forEach((cell) => {
      if (cell.t === 'water') return;
      const x1 = X(cell.i) + rw * 0.9, y1 = Y(cell.j) + rw * 0.9, x2 = X(cell.i + 1) - rw * 0.9, y2 = Y(cell.j + 1) - rw * 0.9;
      const w = x2 - x1, h = y2 - y1;
      if (w <= 4 || h <= 4) return;
      c.fillStyle = cell.t === 'park' ? P.park : P.block;
      roundRect(c, x1, y1, w, h, 6); c.fill();
      if (cell.t === 'park') {
        if (cell.pond) { c.fillStyle = P.water; c.beginPath(); c.ellipse(x1 + w * 0.5, y1 + h * 0.55, w * 0.22, h * 0.16, 0, 0, Math.PI * 2); c.fill(); }
        cell.trees.forEach((t) => {
          const r = Math.min(w, h) * 0.08 * t.s;
          c.fillStyle = P.tree2; c.beginPath(); c.arc(x1 + t.x * w + 1, y1 + t.y * h + 2, r, 0, Math.PI * 2); c.fill();
          c.fillStyle = P.tree; c.beginPath(); c.arc(x1 + t.x * w, y1 + t.y * h, r, 0, Math.PI * 2); c.fill();
        });
      } else {
        cell.b.forEach((b) => {
          const bx = x1 + b.x * w, by = y1 + b.y * h, bw = b.w * w, bh = b.h * h;
          if (bw < 3 || bh < 3) return;
          c.fillStyle = P.shadow; roundRect(c, bx + b.hgt * 0.6, by + b.hgt * 0.8, bw, bh, 3); c.fill();
          c.fillStyle = P.roofs[b.c]; roundRect(c, bx, by, bw, bh, 3); c.fill();
          c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1; c.strokeRect(bx + 2.5, by + 2.5, Math.max(0, bw - 5), Math.max(0, bh - 5));
        });
      }
    });
    /* Đường */
    const edges = [];
    for (let j = 0; j < city.ny; j++) for (let i = 0; i < city.nx - 1; i++) edges.push([i, j, i + 1, j, j === city.majorRow]);
    for (let i = 0; i < city.nx; i++) for (let j = 0; j < city.ny - 1; j++) if (city.hasV(i, j)) edges.push([i, j, i, j + 1, i === city.majorCol]);
    c.lineCap = 'round';
    const pass = (major, cas) => edges.forEach((e) => {
      if (!!e[4] !== major) return;
      c.strokeStyle = cas ? (major ? P.majorCase : P.casing) : (major ? P.major : P.road);
      c.lineWidth = (major ? rw * 1.35 : rw) + (cas ? 2.5 : 0);
      c.beginPath(); c.moveTo(X(e[0]), Y(e[1])); c.lineTo(X(e[2]), Y(e[3])); c.stroke();
    });
    pass(false, true); pass(true, true); pass(false, false); pass(true, false);
    /* Vạch giữa đường lớn */
    c.setLineDash([6, 7]); c.lineWidth = 1.4; c.strokeStyle = dark ? 'rgba(255,230,160,.55)' : 'rgba(255,255,255,.95)';
    c.beginPath(); c.moveTo(X(0), Y(city.majorRow)); c.lineTo(X(city.nx - 1), Y(city.majorRow)); c.stroke();
    c.beginPath(); c.moveTo(X(city.majorCol), Y(0)); c.lineTo(X(city.majorCol), Y(city.ny - 1)); c.stroke();
    c.setLineDash([]);
    /* Cầu */
    city.bridges.forEach((i) => {
      const x = X(i), ya = Y(city.river) + rw * 0.6, yb = Y(city.river + 1) - rw * 0.6;
      c.strokeStyle = dark ? '#8a7a66' : '#b9a58a'; c.lineWidth = 2;
      c.beginPath(); c.moveTo(x - rw * 0.75, ya); c.lineTo(x - rw * 0.75, yb); c.moveTo(x + rw * 0.75, ya); c.lineTo(x + rw * 0.75, yb); c.stroke();
    });
    /* Tên đường */
    c.fillStyle = P.label; c.font = `600 ${clamp(W / 60, 9, 12)}px system-ui, sans-serif`; c.textBaseline = 'middle';
    c.fillText(city.names[0], X(0) + 6, Y(city.majorRow) + (city.majorRow === 0 ? rw + 6 : -rw - 6));
    c.save(); c.translate(X(city.majorCol) + rw + 6, Y(0) + 8); c.rotate(Math.PI / 2); c.fillText(city.names[1], 0, 0); c.restore();
    c.fillStyle = dark ? '#9cc9ee' : '#3d7fb8'; c.font = `italic 700 ${clamp(W / 50, 10, 14)}px system-ui, sans-serif`;
    const rv = t('Sông 1277');
    c.fillText(rv, Math.max(6, X(city.nx - 1) - c.measureText(rv).width - 6), (ry1 + ry2) / 2);
    lw = W; lh = H; ldark = dark;
  }
  function roundRect(c, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
  }
  function pin(c, x, y, color, emoji, label) {
    c.save();
    c.fillStyle = 'rgba(0,0,0,.25)'; c.beginPath(); c.ellipse(x, y + 2, 8, 3, 0, 0, Math.PI * 2); c.fill();
    c.fillStyle = color; c.beginPath(); c.moveTo(x, y); c.bezierCurveTo(x - 6, y - 10, x - 16, y - 16, x - 16, y - 28); c.arc(x, y - 28, 16, Math.PI, 0); c.bezierCurveTo(x + 16, y - 16, x + 6, y - 10, x, y); c.fill();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(x, y - 28, 12, 0, Math.PI * 2); c.fill();
    c.font = '15px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(emoji, x, y - 27);
    if (label) {
      c.font = '800 11px system-ui, sans-serif';
      const tw = c.measureText(label).width + 14;
      const ly = y - 66 < 2 ? y + 8 : y - 66;
      const lx = clamp(x, tw / 2 + 2, c.canvas.width / Math.min(window.devicePixelRatio || 1, 2) - tw / 2 - 2);
      c.fillStyle = color; roundRect(c, lx - tw / 2, ly, tw, 20, 10); c.fill();
      c.fillStyle = '#fff'; c.fillText(label, lx, ly + 10);
    }
    c.restore();
  }
  function frame(tm) {
    raf = 0;
    if (!cv || !cv.isConnected || !order) { stop(); return; }
    const W = cv.clientWidth, H = Math.round(clamp(W * (W < 600 ? 0.95 : 0.72), 260, 540));
    if (W < 60) { raf = requestAnimationFrame(frame); return; }
    const dark = document.documentElement.dataset.theme === 'dark';
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.height = H + 'px'; }
    if (!layer || lw !== W || lh !== H || ldark !== dark) drawStatic(W, H, dark);
    const c = cv.getContext('2d');
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.drawImage(layer, 0, 0);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    const P = dark ? PAL.dark : PAL.light;
    const { rw, X, Y } = geo(W, H);
    /* Sóng nước */
    const ry1 = Y(city.river) + rw * 0.9, ry2 = Y(city.river + 1) - rw * 0.9;
    c.strokeStyle = 'rgba(255,255,255,.35)'; c.lineWidth = 1.2;
    for (let k = 1; k <= 3; k++) {
      const yy = ry1 + (ry2 - ry1) * k / 4;
      c.beginPath();
      for (let x = 0; x <= W; x += 8) { const y = yy + Math.sin(x / 18 + tm / 600 + k) * 2; x ? c.lineTo(x, y) : c.moveTo(x, y); }
      c.stroke();
    }
    /* Lộ trình */
    const pts = city.path.map(([i, j]) => [X(i), Y(j)]);
    const seg = []; let L = 0;
    for (let k = 1; k < pts.length; k++) { const d = Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]); seg.push(d); L += d; }
    const st = stageOf(order);
    const tt = now();
    let p = st < 2 ? 0 : st === 3 ? 1 : clamp((tt - order.created - order.t2) / (order.t3 - order.t2), 0, 1);
    p = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2; /* chạy nhanh dần rồi chậm dần */
    const at = (dist) => {
      let acc = 0;
      for (let k = 0; k < seg.length; k++) {
        if (acc + seg[k] >= dist) { const f = seg[k] ? (dist - acc) / seg[k] : 0; return [pts[k][0] + (pts[k + 1][0] - pts[k][0]) * f, pts[k][1] + (pts[k + 1][1] - pts[k][1]) * f, k]; }
        acc += seg[k];
      }
      const e = pts[pts.length - 1]; return [e[0], e[1], seg.length - 1];
    };
    const pos = at(L * p);
    c.lineCap = 'round'; c.lineJoin = 'round';
    c.strokeStyle = P.route; c.globalAlpha = 0.25; c.lineWidth = rw * 0.95;
    c.beginPath(); pts.forEach((q, k) => (k ? c.lineTo(q[0], q[1]) : c.moveTo(q[0], q[1]))); c.stroke();
    c.globalAlpha = 1; c.lineWidth = rw * 0.42; c.setLineDash([rw * 0.9, rw * 0.7]); c.lineDashOffset = -tm / 40;
    c.beginPath(); c.moveTo(pos[0], pos[1]); for (let k = pos[2] + 1; k < pts.length; k++) c.lineTo(pts[k][0], pts[k][1]); c.stroke();
    c.setLineDash([]); c.lineWidth = rw * 0.5;
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k <= pos[2]; k++) c.lineTo(pts[k][0], pts[k][1]); c.lineTo(pos[0], pos[1]); c.stroke();
    /* Điểm quán & nhà */
    pin(c, pts[0][0], pts[0][1], '#e53935', '🍜', t('Quán 1277'));
    const e = pts[pts.length - 1];
    pin(c, e[0], e[1], '#16a34a', '🏠', t('Nhà mình'));
    /* Tài xế */
    const pulse = (tm / 900) % 1;
    c.fillStyle = `rgba(229,57,53,${0.35 * (1 - pulse)})`; c.beginPath(); c.arc(pos[0], pos[1], 14 + pulse * 18, 0, Math.PI * 2); c.fill();
    c.fillStyle = '#fff'; c.strokeStyle = P.route; c.lineWidth = 3;
    c.beginPath(); c.arc(pos[0], pos[1], 15, 0, Math.PI * 2); c.fill(); c.stroke();
    c.font = '17px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(order.rider || '🛵', pos[0], pos[1] + (st === 2 ? Math.sin(tm / 90) * 1 : 0));
    raf = requestAnimationFrame(frame);
  }
  function start(canvas, o) {
    stop();
    cv = canvas; order = o;
    city = gen(o.seed || 1277);
    layer = null;
    raf = requestAnimationFrame(frame);
  }
  function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
  return { start, stop };
})();

/* ---------- Ảnh chia sẻ đơn hàng ---------- */
function loadImg(src) {
  return new Promise((res) => {
    const im = new Image();
    im.crossOrigin = 'anonymous';
    im.referrerPolicy = 'no-referrer';
    const to = setTimeout(() => res(null), 4000);
    im.onload = () => { clearTimeout(to); res(im); };
    im.onerror = () => { clearTimeout(to); res(null); };
    im.src = src;
  });
}
async function orderImage(o) {
  const W = 1080, H = 1350;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const font = (w, s) => `${w} ${s}px ${SYS_FONT}`;
  const g = c.createLinearGradient(0, 0, W, 420);
  g.addColorStop(0, '#e53935'); g.addColorStop(0.6, '#d81b60'); g.addColorStop(1, '#ff6a3d');
  c.fillStyle = '#fff8f3'; c.fillRect(0, 0, W, H);
  c.fillStyle = g; c.fillRect(0, 0, W, 420);
  c.fillStyle = '#fff'; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  c.font = font(800, 64); c.fillText('🍜 ' + BRAND, 60, 110);
  c.font = font(600, 34); c.fillText(t('Đặt Đồ Ăn Ảo – Chỉ Vui, Không Lo Gì Cả'), 60, 165, W - 120);
  const first = o.items[0];
  const im = first ? await loadImg(first.img) : null;
  const ix = 60, iy = 220, iw = W - 120, ih = 440;
  c.save(); c.beginPath(); c.roundRect ? c.roundRect(ix, iy, iw, ih, 36) : c.rect(ix, iy, iw, ih); c.clip();
  if (im) {
    const r = Math.max(iw / im.width, ih / im.height), dw = im.width * r, dh = im.height * r;
    try { c.drawImage(im, ix + (iw - dw) / 2, iy + (ih - dh) / 2, dw, dh); } catch (e) { /* bỏ qua */ }
  } else {
    c.fillStyle = '#fde3d6'; c.fillRect(ix, iy, iw, ih);
    c.font = '220px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(first ? (first.emoji || '🍜') : '🍜', W / 2, iy + ih / 2);
  }
  c.restore();
  let y = 740; c.textAlign = 'left'; c.textBaseline = 'alphabetic';
  c.fillStyle = '#16a34a'; c.font = font(800, 50);
  c.fillText(stageOf(o) === 3 ? '✅ ' + t('Đã giao hàng thành công') : '⏳ ' + t(STAGES[stageOf(o)].t), 60, y, W - 120);
  y += 60; c.fillStyle = '#8a7468'; c.font = font(600, 30);
  c.fillText(`${t('Mã đơn #{c}', { c: o.code })}  •  ${dateTime(o.created)}`, 60, y, W - 120);
  y += 60; c.fillStyle = '#2b1d16';
  o.items.slice(0, 5).forEach((it) => {
    c.font = font(700, 36);
    const name = `${itName(it)} x${it.qty}`;
    c.fillText(name.length > 30 ? name.slice(0, 29) + '…' : name, 60, y, W - 400);
    c.textAlign = 'right'; c.fillStyle = '#e53935'; c.fillText(fmt(it.unit * it.qty), W - 60, y);
    c.textAlign = 'left'; c.fillStyle = '#2b1d16'; y += 54;
  });
  if (o.items.length > 5) { c.font = font(600, 30); c.fillStyle = '#8a7468'; c.fillText('… ' + moreText(o.items.length - 5), 60, y); y += 50; }
  c.strokeStyle = '#f1dfd3'; c.lineWidth = 3; c.setLineDash([12, 10]); c.beginPath(); c.moveTo(60, y - 18); c.lineTo(W - 60, y - 18); c.stroke(); c.setLineDash([]);
  y += 30; c.font = font(800, 44); c.fillStyle = '#2b1d16'; c.fillText(t('Tổng cộng'), 60, y);
  c.textAlign = 'right'; c.fillStyle = '#e53935'; c.fillText(fmt(o.total), W - 60, y); c.textAlign = 'left';
  c.font = font(600, 28); c.fillStyle = '#8a7468';
  c.fillText(`📍 ${t('Nhà mình')}  •  💳 ${payName(o.pay)}`, 60, Math.min(y + 60, H - 110), W - 120);
  c.fillStyle = '#e53935'; c.fillRect(0, H - 80, W, 80);
  c.fillStyle = '#fff'; c.font = font(700, 28); c.textAlign = 'center';
  c.fillText(t('Đơn hàng ảo – chỉ vui, không giao thật 😄'), W / 2, H - 30, W - 60);
  return new Promise((res) => {
    try { cv.toBlob((b) => res(b), 'image/png'); } catch (e) { res(null); }
  });
}

/* ---------- Thông báo nhỏ (toast) & hộp thoại ---------- */
let toastT = 0;
function toast(msg, warn = false) {
  const t = $('#toast');
  if (!t) return;
  t.className = 'toast' + (warn ? ' warn' : '');
  t.innerHTML = `${ic(warn ? 'alert' : 'checkc')}<span>${esc(msg)}</span>`;
  requestAnimationFrame(() => t.classList.add('show'));
  clearTimeout(toastT);
  toastT = setTimeout(() => t.classList.remove('show'), 2600);
}
let modalClose = null;
function modal(html, cls = '', onClose = null) {
  closeModal(true);
  const root = $('#modal-root');
  const el = document.createElement('div');
  el.className = 'mo ' + cls;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.innerHTML = cls.includes('qrfull') ? html : `<div class="mo-card">${html}</div>`;
  el.addEventListener('click', (e) => { if (e.target === el) closeModal(); });
  root.appendChild(el);
  document.body.style.overflow = 'hidden';
  modalClose = onClose;
  return el;
}
function closeModal(instant = false) {
  const el = $('#modal-root .mo');
  const fn = modalClose; modalClose = null;
  if (fn) try { fn(); } catch (e) { /* bỏ qua */ }
  document.body.style.overflow = '';
  if (!el) return;
  if (instant) { el.remove(); return; }
  el.classList.add('out');
  setTimeout(() => el.remove(), 220);
}
function alertBox(title, sub, btns) {
  modal(`<button class="m-x" data-act="close-modal" aria-label="${esc(t('Đóng'))}">${ic('x')}</button>
    <div class="alert-ic">${ic('alert')}</div>
    <div class="alert-t">${title}</div>${sub ? `<div class="alert-s">${sub}</div>` : '<div style="height:12px"></div>'}
    <div class="alert-acts">${btns || `<button class="btn btn-red" data-act="close-modal">${t('Đã hiểu')}</button>`}</div>`);
}

/* ---------- Chọn món ngẫu nhiên ---------- */
function rndCardHtml(d) {
  return `${ph(d)}<div class="rnd-b"><div class="rnd-n">${esc(dName(d))}</div>
    <div class="stars-row">${ic('star', 'fill')} <b>${fmtRating(d.rating)}</b> ${stars(d.rating)}</div>
    <div class="price" style="font-size:1.35rem">${fmt(d.price)}</div></div>`;
}
function openRandom() {
  modal(`<button class="m-x" data-act="close-modal" aria-label="${esc(t('Thoát'))}">${ic('x')}</button>
    <div class="rnd-title">${ic('dice')} ${t('Hôm nay ăn gì?')}</div>
    <div class="rnd-card" id="rndCard"></div>
    <div class="rnd-acts">
      <button class="btn btn-ghost" data-act="random-again" id="rndAgain">${ic('refresh')} ${t('Chọn lại')}</button>
      <button class="btn btn-red" data-act="random-view" id="rndView">${t('Xem món')}</button>
    </div>`);
  spin();
}
function spin() {
  const box = $('#rndCard');
  if (!box || UI.spinning) return;
  UI.spinning = true;
  ['#rndAgain', '#rndView'].forEach((s) => { const b = $(s); if (b) b.disabled = true; });
  box.className = 'rnd-card spinning';
  const final = MENU[Math.floor(Math.random() * MENU.length)];
  let delay = 60, last = -1, total = 0;
  const step = () => {
    if (!box.isConnected) { UI.spinning = false; return; }
    let i; do { i = Math.floor(Math.random() * MENU.length); } while (i === last && MENU.length > 1);
    last = i;
    total += delay;
    if (total > 1500) {
      UI.rndId = final.id;
      box.innerHTML = rndCardHtml(final);
      box.className = 'rnd-card';
      void box.offsetWidth;
      box.className = 'rnd-card landed';
      UI.spinning = false;
      ['#rndAgain', '#rndView'].forEach((s) => { const b = $(s); if (b) b.disabled = false; });
      if (navigator.vibrate) try { navigator.vibrate(40); } catch (e) { /* bỏ qua */ }
      return;
    }
    box.innerHTML = rndCardHtml(MENU[i]);
    delay = Math.min(260, delay * 1.18);
    setTimeout(step, delay);
  };
  step();
}

/* ---------- Mã QR toàn màn hình (giữ màn hình sáng) ---------- */
let wakeLock = null;
async function openQrFull() {
  const el = modal(`<div class="qrf">
      <button class="m-x" data-act="close-modal" aria-label="${esc(t('Đóng'))}">${ic('x')}</button>
      <div class="qrf-t">🍜 ${BRAND}</div>
      <canvas id="qrBig" aria-label="${esc(t('Mã QR của trang'))}"></canvas>
      <div class="qrf-l">${esc(pageUrl())}</div>
      <div class="qrf-l">${t('Quét mã bằng camera để mở trang')}</div>
    </div>`, 'qrfull', async () => {
    if (wakeLock) { try { await wakeLock.release(); } catch (e) { /* bỏ qua */ } wakeLock = null; }
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  });
  try { QR.draw($('#qrBig'), pageUrl(), 10); } catch (e) { toast(t('Không tạo được mã QR'), true); }
  try { if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' }); } catch (e) { /* bỏ qua */ }
  try { if ('wakeLock' in navigator) wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* bỏ qua */ }
}

/* ---------- Sao chép & chia sẻ ---------- */
async function copyText(text) {
  try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; } } catch (e) { /* thử cách khác */ }
  try {
    const a = document.createElement('textarea');
    a.value = text; a.setAttribute('readonly', ''); a.style.position = 'fixed'; a.style.opacity = '0';
    document.body.appendChild(a); a.select(); const ok = document.execCommand('copy'); a.remove();
    return ok;
  } catch (e) { return false; }
}
async function sharePage() {
  const data = { title: BRAND + ' | ' + t('Đặt Đồ Ăn Ảo'), text: '🍜 ' + BRAND + ' – ' + t('Đặt đồ ăn ảo cho vui, không lo gì cả!'), url: pageUrl() };
  if (navigator.share) {
    try { await navigator.share(data); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  if (await copyText(data.url)) toast(t('Đã sao chép link – dán để chia sẻ nhé!'));
  else toast(t('Không chia sẻ được trên trình duyệt này'), true);
}
async function shareOrder(o) {
  const text = orderText(o);
  const blob = await orderImage(o);
  const file = blob ? new File([blob], `GiaoAnNgon-${o.code}.png`, { type: 'image/png' }) : null;
  if (navigator.share) {
    try {
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: t('Đơn hàng #{c}', { c: o.code }), text });
      } else {
        await navigator.share({ title: t('Đơn hàng #{c}', { c: o.code }), text });
      }
      return;
    } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  if (blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `GiaoAnNgon-${o.code}.png`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  await copyText(text);
  toast(t('Đã tải ảnh đơn hàng & sao chép nội dung'));
}

/* ---------- Thông báo trên thiết bị ---------- */
let notifAsked = false;
async function askNotif() {
  if (!('Notification' in window) || Notification.permission !== 'default') return;
  try {
    const r = Notification.requestPermission();
    if (r && r.then) await r;
  } catch (e) { /* bỏ qua */ }
  const row = $('#notifRow'); if (row) row.innerHTML = notifHtml();
}
function swReg(waitActive) {
  if (!('serviceWorker' in navigator)) return Promise.resolve(null);
  const p = waitActive ? navigator.serviceWorker.ready : navigator.serviceWorker.getRegistration();
  return Promise.race([Promise.resolve(p).catch(() => null), new Promise((r) => setTimeout(() => r(null), waitActive ? 6000 : 1500))]);
}
/* Đường link đẹp của trang (thư mục chứa index.html) — không bao giờ trỏ tới script.js */
const appBase = () => location.origin + location.pathname.replace(/[^/]*$/, '');
async function notify(title, opts) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try { const reg = await swReg(); if (reg && reg.showNotification) { await reg.showNotification(title, opts); return; } } catch (e) { /* thử cách khác */ }
  try { new Notification(title, opts); } catch (e) { /* bỏ qua */ }
}
/* Nội dung thông báo theo ngôn ngữ đang chọn (Service Worker dùng lại khi trang đã đóng) */
const notifTitle = () => BRAND + ' – ' + t('Giao hàng thành công') + ' ✅';
function notifBody(o) {
  const first = o.items[0] || {};
  const more = o.items.length - 1;
  const name = (itName(first) || t('Món ăn')) + (more > 0 ? ' ' + t('và {n} món khác', { n: more }) : '');
  return t('Đơn #{c}: {n} đã giao thành công tới Nhà mình. Chúc bạn ngon miệng! 😋', { c: o.code, n: name });
}
function orderNotifOpts(o) {
  const first = o.items[0] || {};
  return {
    body: notifBody(o),
    icon: first.img, image: first.img, tag: 'order-' + o.code, renotify: true,
    vibrate: [120, 60, 120], timestamp: o.created + o.t3,
    data: { url: appBase() + '#/order/' + o.code }
  };
}

/* ---------- Dữ liệu dùng chung với Service Worker (để báo khi đã thoát trình duyệt) ---------- */
const DATA_CACHE = '1277foods-data';
async function readData(name, def) {
  try { if (!('caches' in window)) return def; const c = await caches.open(DATA_CACHE); const r = await c.match(appBase() + name); return r ? await r.json() : def; } catch (e) { return def; }
}
async function writeData(name, val) {
  try { if (!('caches' in window)) return; const c = await caches.open(DATA_CACHE); await c.put(appBase() + name, new Response(JSON.stringify(val), { headers: { 'Content-Type': 'application/json' } })); } catch (e) { /* bỏ qua */ }
}
function syncSwData() {
  const cutoff = now() - 86400000;
  return writeData('__orders.json', S.orders.filter((o) => o.created + o.t3 > cutoff).map((o) => {
    const first = o.items[0] || {};
    return { code: o.code, at: o.created + o.t3, name: itName(first), more: o.items.length - 1, img: first.img || '', total: o.total, title: notifTitle(), body: notifBody(o) };
  })).then(() => writeData('__generic.json', { title: notifTitle(), body: t('Đơn hàng của bạn đã giao thành công tới Nhà mình. Chúc bạn ngon miệng! 😋') }));
}
async function markNotified(code) {
  const done = await readData('__notified.json', []);
  if (done.includes(code)) return false;
  done.push(code);
  await writeData('__notified.json', done.slice(-200));
  return true;
}

/* ---------- Thông báo đẩy (Web Push qua Apps Script) ---------- */
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function b64uBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function getVapid() {
  /* Đổi link Apps Script → lấy lại khoá mới (tránh lệch khoá thông báo) */
  if (S.vapid && S.vapidSrc === scriptUrl()) return S.vapid;
  const j = await callScript({ action: 'vapid' });
  if (j && typeof j.key === 'string' && /^[A-Za-z0-9_-]{80,100}$/.test(j.key)) { S.vapid = j.key; S.vapidSrc = scriptUrl(); save(); return j.key; }
  return null;
}
async function ensurePush() {
  if (!pushSupported() || Notification.permission !== 'granted' || !scriptUrl() || !navigator.onLine) return null;
  const reg = await swReg(true);
  if (!reg || !reg.pushManager) return null;
  const key = await getVapid();
  if (!key) return null;
  let sub = await reg.pushManager.getSubscription();
  if (sub && S.pushKey !== key) { try { await sub.unsubscribe(); } catch (e) { /* bỏ qua */ } sub = null; }
  if (!sub) {
    sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uBytes(key) });
    S.pushKey = key; save();
  }
  return sub;
}
async function schedulePush(o) {
  try {
    await syncSwData();
    const sub = await ensurePush();
    if (!sub || !sub.endpoint) return false;
    const wait = Math.max(0, o.created + o.t3 - now());
    const u = scriptUrl();
    const qs = new URLSearchParams({ action: 'schedule', code: o.code, wait: String(wait), ep: sub.endpoint, site: location.origin }).toString();
    fetch(u + (u.includes('?') ? '&' : '?') + qs, { method: 'GET', cache: 'no-store', keepalive: true, redirect: 'follow' }).catch(() => {});
    o.pushed = true; save();
    return true;
  } catch (e) {
    return false;
  }
}

/* ---------- Lượt truy cập (Google Sheets) ---------- */
function scriptUrl() {
  let u = String(SCRIPT_URL || '').trim();
  if (u && !/^https?:\/\//i.test(u)) { try { u = atob(u).trim(); } catch (e) { u = ''; } }
  return /^https:\/\/script\.google(usercontent)?\.com\//.test(u) ? u : '';
}
let visitState = 'init';
function visitStatusHtml() {
  if (!scriptUrl()) return '<i class="dot"></i><span>Chưa gắn link Apps Script</span>';
  if (!navigator.onLine || visitState === 'off') return '<i class="dot off"></i><span>Ngoại tuyến – số gần nhất</span>';
  if (visitState === 'live') return '<i class="dot live"></i><span>Đang cập nhật trực tiếp</span>';
  return '<i class="dot"></i><span>Đang kết nối…</span>';
}
function showCount(n) {
  const el = $('#vNum');
  const st = $('#vSt'); if (st) st.innerHTML = visitStatusHtml();
  if (n == null || !isFinite(n)) return;
  const old = S.lastCount;
  if (old !== n) { S.lastCount = n; save(); }
  if (!el) return;
  const from = Number(String(el.textContent).replace(/\D/g, '')) || 0;
  if (from === n) { el.textContent = numFmt(n); return; }
  if (from > 0 && n > from) visitPlus(n - from);
  const t0 = performance.now(), dur = 900;
  const tick = (t) => {
    const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
    el.textContent = numFmt(Math.round(from + (n - from) * e));
    if (k < 1 && el.isConnected) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
}
async function callScript(params) {
  const u = scriptUrl();
  if (!u) return null;
  const ctl = 'AbortController' in window ? new AbortController() : null;
  const to = setTimeout(() => ctl && ctl.abort(), 12000);
  try {
    const qs = new URLSearchParams(Object.assign({ t: Date.now() }, params)).toString();
    const res = await fetch(u + (u.includes('?') ? '&' : '?') + qs, { method: 'GET', cache: 'no-store', redirect: 'follow', signal: ctl ? ctl.signal : undefined });
    const j = await res.json();
    return j && j.ok ? j : null;
  } catch (e) { return null; } finally { clearTimeout(to); }
}
/* Hiện nhanh "+N" cạnh con số khi có lượt mới */
function visitPlus(d) {
  const box = $('.visits');
  if (!box) return;
  $$('.v-plus', box).forEach((x) => x.remove());
  const s = document.createElement('span');
  s.className = 'v-plus'; s.setAttribute('aria-hidden', 'true'); s.textContent = '+' + numFmt(d);
  box.appendChild(s);
  setTimeout(() => s.remove(), 1800);
}
/* Cập nhật trực tiếp: hỏi nhanh (4 giây) khi số đang thay đổi, giãn dần tới 15 giây khi đứng yên */
const VISIT_FAST = 4000, VISIT_SLOW = 15000;
let visitTimer = 0, visitBusy = false, visitSame = 0;
function nextVisit() {
  clearTimeout(visitTimer);
  const wait = visitSame < 15 ? VISIT_FAST : visitSame < 30 ? 8000 : VISIT_SLOW;
  visitTimer = setTimeout(async () => {
    if (document.visibilityState === 'visible') await refreshVisits();
    nextVisit();
  }, wait);
}
/* Quay lại trang, có mạng lại, bấm vào cửa sổ: lấy số mới nhất ngay */
function visitNow() { visitSame = 0; refreshVisits(); nextVisit(); }
async function refreshVisits() {
  if (!scriptUrl() || visitBusy) { showCount(S.lastCount); return; }
  if (!navigator.onLine) { visitState = 'off'; showCount(S.lastCount); return; }
  visitBusy = true;
  try {
    if (!S.vid) { S.vid = uid(); save(); }
    let j;
    if (!S.visitDone) {
      j = await callScript({ action: 'visit', vid: S.vid });
      if (j) { S.visitDone = true; save(); }
    } else {
      j = await callScript({ action: 'count' });
    }
    visitState = j ? 'live' : 'off';
    const n = j ? Number(j.count) : NaN;
    if (j && isFinite(n)) { visitSame = n === S.lastCount ? visitSame + 1 : 0; showCount(n); }
    else showCount(S.lastCount);
  } finally { visitBusy = false; }
}
function startVisits() {
  visitNow();
  window.addEventListener('focus', () => { if (visitSame > 2) visitNow(); });
  window.addEventListener('pageshow', (e) => { if (e.persisted) visitNow(); });
}

/* ---------- Giao diện, phông, cỡ chữ ---------- */
const mq = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
function applyTheme() {
  const dark = S.theme === 'dark' || (S.theme === 'system' && mq && mq.matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  const m = $('meta[name="theme-color"]'); if (m) m.setAttribute('content', dark ? '#140f0c' : '#e53935');
}
const fontLoaded = new Set();
function loadFont(f) {
  if (!f || !f.g || fontLoaded.has(f.k)) return;
  fontLoaded.add(f.k);
  const l = document.createElement('link');
  l.rel = 'stylesheet';
  l.href = `https://fonts.googleapis.com/css2?family=${f.g}&display=swap`;
  document.head.appendChild(l);
}
function applyFont() {
  const f = FONTS.find((x) => x.k === S.font) || FONTS[0];
  loadFont(f);
  document.documentElement.style.setProperty('--font', fontStack(f));
}
function applyFs() {
  document.documentElement.style.setProperty('--fs', String(1 + S.fontScale * 0.08));
  const v = $('#fsVal'); if (v) v.textContent = fsText();
  $$('.fs-btn[data-v="0"]').forEach((b) => b.classList.toggle('on', S.fontScale === 0));
}
function applyLang() {
  document.documentElement.lang = L();
  const m = $('meta[name="description"]'); if (m) m.setAttribute('content', t('Trang web giả lập đặt đồ ăn trực tuyến: xem món, chọn món, tạo đơn hàng cho vui. Không giao hàng thật, không trả tiền thật.'));
}
/* Tỷ giá mới về: cập nhật giá trên trang (không làm mất chữ đang gõ) */
function onFxChange() {
  const a = document.activeElement;
  if ($('#modal-root .mo') || (a && a.tagName === 'INPUT')) { const n = $('#fxNote'); if (n) n.innerHTML = fxNote(); return; }
  render(true);
}
function setOn(act, val) { $$(`[data-act="${act}"]`).forEach((b) => b.classList.toggle('on', b.dataset.v === val)); }

function updateBadges(pop = false) {
  const n = cartCount();
  $$('[data-cartn]').forEach((b) => {
    b.textContent = n > 99 ? '99+' : n;
    b.classList.toggle('hide', !n);
    if (pop) { b.classList.remove('pop'); void b.offsetWidth; b.classList.add('pop'); }
  });
  const a = activeOrders().length;
  $$('[data-actn]').forEach((b) => { b.textContent = a; b.classList.toggle('hide', !a); });
}
function flyToCart(fromEl) {
  const cart = $('.cart-btn');
  if (!fromEl || !cart || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const a = fromEl.getBoundingClientRect(), b = cart.getBoundingClientRect();
  const f = document.createElement('div');
  f.className = 'fly';
  const im = fromEl.querySelector('img');
  if (im && im.complete && im.naturalWidth) f.innerHTML = `<img src="${esc(im.src)}" alt="">`; else f.textContent = '🍜';
  const s = 64;
  Object.assign(f.style, { left: a.left + a.width / 2 - s / 2 + 'px', top: a.top + a.height / 2 - s / 2 + 'px', width: s + 'px', height: s + 'px' });
  document.body.appendChild(f);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2), dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const anim = f.animate([
    { transform: 'translate(0,0) scale(1)', opacity: 1 },
    { transform: `translate(${dx * 0.5}px, ${dy * 0.5 - 80}px) scale(.8)`, opacity: 1, offset: 0.55 },
    { transform: `translate(${dx}px, ${dy}px) scale(.2)`, opacity: 0.6 }
  ], { duration: 750, easing: 'cubic-bezier(.5,0,.5,1)' });
  anim.onfinish = () => f.remove();
}
function confetti() {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = ['#e53935', '#ff6a3d', '#f5a524', '#16a34a', '#3b82f6', '#d81b60'];
  for (let i = 0; i < 70; i++) {
    const c = document.createElement('i');
    c.className = 'confetti';
    c.style.left = Math.random() * 100 + 'vw';
    c.style.background = colors[i % colors.length];
    c.style.animationDuration = 1.8 + Math.random() * 1.6 + 's';
    c.style.animationDelay = Math.random() * 0.4 + 's';
    c.style.transform = `rotate(${Math.random() * 360}deg)`;
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 4200);
  }
}

/* ---------- Bộ máy trò chơi: Shipper, quốc kỳ, XP/Level, Xu, nhiệm vụ, thành tích, chuỗi ngày ---------- */
const XP_ORDER = 40, XP_DISH = 10, XU_ORDER = 10, XU_DISH = 2;
const STREAK_MS = [3, 7, 14, 30, 60, 100];
const lvNeed = (lv) => 100 + 50 * (lv - 1);
const lvReward = (lv) => 20 * lv;
const nx = (arr) => (arr && (arr[L() === 'vi' ? 0 : LANG_IDX[L()] + 1] || arr[0])) || '';

/* Ngày theo giờ máy (YYYY-MM-DD) */
const dayKey = (ts = now()) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const dayDate = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d, 12); };
const dayAdd = (k, n) => { const d = dayDate(k); d.setDate(d.getDate() + n); return dayKey(d.getTime()); };

const G = () => { if (!S.g) S.g = newG(); return S.g; };
const hasLog = (id) => G().log.some((r) => r[0] === id);
const xpTotal = () => G().log.reduce((a, r) => a + r[1], 0);
const xuTotal = () => G().log.reduce((a, r) => a + r[2], 0);
const ordersDone = () => G().log.filter((r) => r[0].startsWith('o:')).length;
const shpCount = () => G().shp.length;
const flgCount = () => G().flg.length;
const curShipper = () => { const s = G().shp; return s.length ? s[s.length - 1][0] : ''; };
const curFlag = () => { const f = G().flg; return f.length ? FLAG_BY.get(f[f.length - 1][0]) : null; };
const shpName = (s) => t('Shipper {n}', { n: nx(s.n) });
const grpName = (k) => { const g = SHP_GROUPS.find((x) => x[0] === k); return g ? t(g[2]) : ''; };

function levelInfo(xp = xpTotal()) {
  let lv = 1, acc = 0;
  while (lv < 999 && xp >= acc + lvNeed(lv)) { acc += lvNeed(lv); lv++; }
  return { lv, cur: xp - acc, need: lvNeed(lv), total: xp, pct: Math.min(100, Math.round(((xp - acc) / lvNeed(lv)) * 100)) };
}
const titleRow = (lv) => TITLES.filter((r) => r[0] <= lv).pop() || TITLES[0];
const titleOf = (lv) => nx(titleRow(lv).slice(1));
const titleAt = (lv) => TITLES.find((r) => r[0] === lv) || null;

/* Thêm một dòng thưởng (mỗi id chỉ một lần) và tự lên cấp */
function addLog(id, xp, xu, ts, ev) {
  if (hasLog(id)) return false;
  const before = levelInfo().lv;
  G().log.push([id, xp, xu, ts]);
  const after = levelInfo().lv;
  for (let lv = before + 1; lv <= after; lv++) {
    if (hasLog('l:' + lv)) continue;
    G().log.push(['l:' + lv, 0, lvReward(lv), ts]);
    ev.push({ k: 'level', lv, xu: lvReward(lv) });
  }
  return true;
}

/* Chuỗi ngày: hiện tại (tính tới hôm nay hoặc hôm qua) và dài nhất */
function streakOf(days, today = dayKey()) {
  const set = new Set(days);
  const start = set.has(today) ? today : set.has(dayAdd(today, -1)) ? dayAdd(today, -1) : null;
  let cur = 0, runStart = null;
  for (let d = start; d && set.has(d); d = dayAdd(d, -1)) { cur++; runStart = d; }
  let best = 0, run = 0, prev = null;
  [...set].sort().forEach((d) => { run = prev && dayAdd(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; });
  return { cur, best, runStart, done: set.has(today) };
}
function addDay(kind, day, ts, ev) {
  const g = G(), arr = kind === 'l' ? g.ld : g.od;
  if (arr.includes(day)) return;
  arr.push(day); arr.sort();
  if (arr.length > 1000) arr.splice(0, arr.length - 1000);
  const s = streakOf(arr, day);
  if (day === dayKey() && s.cur >= 2) ev.push({ k: 'streakUp', kind, n: s.cur });
  STREAK_MS.forEach((m) => {
    if (s.cur >= m && addLog(`s:${kind}:${s.runStart}:${m}`, m * 10, m * 5, ts, ev)) ev.push({ k: 'streak', kind, n: m, xp: m * 10, xu: m * 5 });
  });
}

/* ---- Nhiệm vụ hằng ngày ---- */
const viewedToday = () => { const d = dayKey(); return new Set(S.recent.filter((r) => dayKey(r.t) === d).map((r) => r.id)).size; };
const ordersToday = () => { const d = dayKey(); return G().log.filter((r) => r[0].startsWith('o:') && dayKey(r[3]) === d).length; };
const msDay = () => { const g = G(); if (g.ms.d !== dayKey()) g.ms = { d: dayKey(), c: 0 }; return g.ms; };
const MISSIONS = [
  { id: 'open', e: '📅', n: 'Điểm danh hôm nay', goal: 1, xp: 10, xu: 5, val: () => (G().ld.includes(dayKey()) ? 1 : 0) },
  { id: 'view3', e: '👀', n: 'Xem {n} món khác nhau', goal: 3, xp: 15, xu: 5, val: viewedToday },
  { id: 'col', e: '🧺', n: 'Ghé xem bộ sưu tập Shipper', goal: 1, xp: 10, xu: 5, val: () => msDay().c },
  { id: 'o1', e: '🛵', n: 'Hoàn thành {n} đơn hàng', goal: 1, xp: 30, xu: 10, val: ordersToday },
  { id: 'o3', e: '🏆', n: 'Hoàn thành {n} đơn hàng', goal: 3, xp: 60, xu: 20, val: ordersToday }
];
const misId = (m) => `m:${dayKey()}:${m.id}`;
const misReady = () => MISSIONS.filter((m) => m.val() >= m.goal && !hasLog(misId(m))).length;

/* ---- Thành tích ---- */
const dishesTried = () => new Set(S.orders.filter((o) => o.rw).flatMap((o) => o.items.map((it) => it.id))).size;
const ACHS = [
  { id: 'o1', e: '🥇', n: 'Đơn hàng đầu tiên', d: 'Hoàn thành {n} đơn hàng', goal: 1, xp: 50, xu: 20, val: ordersDone },
  { id: 'o10', e: '🔟', n: '{n} đơn hàng', d: 'Hoàn thành {n} đơn hàng', goal: 10, xp: 100, xu: 50, val: ordersDone },
  { id: 'o50', e: '🎖️', n: '{n} đơn hàng', d: 'Hoàn thành {n} đơn hàng', goal: 50, xp: 300, xu: 150, val: ordersDone },
  { id: 'o100', e: '💯', n: '{n} đơn hàng', d: 'Hoàn thành {n} đơn hàng', goal: 100, xp: 600, xu: 300, val: ordersDone },
  { id: 's10', e: '🧺', n: 'Sưu tầm {n} Shipper', d: 'Sở hữu {n} Shipper', goal: 10, xp: 100, xu: 40, val: shpCount },
  { id: 's50', e: '🎒', n: 'Sưu tầm {n} Shipper', d: 'Sở hữu {n} Shipper', goal: 50, xp: 300, xu: 120, val: shpCount },
  { id: 's100', e: '🏅', n: 'Sưu tầm {n} Shipper', d: 'Sở hữu {n} Shipper', goal: 100, xp: 600, xu: 250, val: shpCount },
  { id: 'sall', e: '👑', n: 'Hoàn thành bộ sưu tập Shipper', d: 'Sở hữu {n} Shipper', goal: SHIPPERS.length, xp: 2000, xu: 1000, val: shpCount },
  { id: 'f5', e: '🗺️', n: 'Nhận {n} quốc kỳ', d: 'Nhận {n} quốc kỳ', goal: 5, xp: 150, xu: 60, val: flgCount },
  { id: 'f15', e: '🌏', n: 'Nhận {n} quốc kỳ', d: 'Nhận {n} quốc kỳ', goal: 15, xp: 400, xu: 160, val: flgCount },
  { id: 'fall', e: '🌐', n: 'Sưu tầm đủ quốc kỳ', d: 'Nhận {n} quốc kỳ', goal: FLAGS.length, xp: 1500, xu: 600, val: flgCount },
  { id: 'l7', e: '📅', n: 'Chuỗi đăng nhập {n} ngày', d: 'Đăng nhập liên tiếp {n} ngày', goal: 7, xp: 150, xu: 60, val: () => streakOf(G().ld).best },
  { id: 'l30', e: '🗓️', n: 'Chuỗi đăng nhập {n} ngày', d: 'Đăng nhập liên tiếp {n} ngày', goal: 30, xp: 500, xu: 200, val: () => streakOf(G().ld).best },
  { id: 'r3', e: '🔥', n: 'Chuỗi đơn hàng {n} ngày', d: 'Hoàn thành đơn {n} ngày liên tiếp', goal: 3, xp: 100, xu: 40, val: () => streakOf(G().od).best },
  { id: 'r7', e: '☄️', n: 'Chuỗi đơn hàng {n} ngày', d: 'Hoàn thành đơn {n} ngày liên tiếp', goal: 7, xp: 300, xu: 120, val: () => streakOf(G().od).best },
  { id: 'menu', e: '🍽️', n: 'Nếm thử cả thực đơn', d: 'Đặt đủ {n} món khác nhau', goal: MENU.length, xp: 200, xu: 80, val: dishesTried },
  { id: 'lv10', e: '⭐', n: 'Đạt cấp {n}', d: 'Lên cấp {n}', goal: 10, xp: 0, xu: 200, val: () => levelInfo().lv }
];
function checkAch(ev, ts = now()) {
  for (let pass = 0; pass < 4; pass++) {
    let any = false;
    ACHS.forEach((a) => {
      if (!hasLog('a:' + a.id) && a.val() >= a.goal && addLog('a:' + a.id, a.xp, a.xu, ts, ev)) { any = true; ev.push({ k: 'ach', id: a.id }); }
    });
    if (!any) break;
  }
}

/* ---- Thưởng khi đơn giao thành công ---- */
function pickShipper() {
  const own = new Set(G().shp.map((r) => emojiKey(r[0])));
  const free = SHIPPERS.filter((s) => !own.has(s.k));
  if (!free.length) return null;
  const buf = new Uint32Array(1);
  try { crypto.getRandomValues(buf); } catch (e) { buf[0] = Math.floor(Math.random() * 4294967295); }
  return free[buf[0] % free.length];
}
function rewardOrder(o, ev) {
  if (o.rw) return;
  o.rw = 1;
  const g = G(), ts = o.created + o.t3;
  const qty = Math.min(10, o.items.reduce((a, it) => a + (it.qty || 0), 0));
  const xp = XP_ORDER + XP_DISH * qty, xu = XU_ORDER + XU_DISH * qty;
  const from = curShipper();
  const pick = pickShipper();
  if (pick) {
    g.shp.push([pick.e, ts, o.code]);
    o.se = pick.e;
    ev.push({ k: 'shp', from, to: pick.e, code: o.code, xp, xu });
    if (g.shp.length >= SHIPPERS.length) ev.push({ k: 'shpAll' });
  } else ev.push({ k: 'shpFull', xp, xu });
  addLog('o:' + o.code, xp, xu, ts, ev);
  addDay('o', dayKey(ts), ts, ev);
  flagsFromOrder(o, ts, ev);
  checkAch(ev, ts);
}
/* Quốc kỳ mở theo MÓN ĂN: đơn giao thành công có món của nước nào → mở khóa quốc kỳ nước đó
   (dòng flg: [mã nước, lúc mở, mã đơn, id món đã mở]) */
function flagsFromOrder(o, ts, ev) {
  const g = G();
  (o.items || []).forEach((it) => {
    const d = byId(it.id), c = d && d.co;
    if (!c || !FLAG_BY.has(c) || g.flg.some((r) => r[0] === c)) return;
    g.flg.push([c, ts, o.code, d.id]);
    if (ev) ev.push({ k: 'flag', c, dish: d.id });
  });
}
/* Chuyển dữ liệu cũ (quốc kỳ theo mốc số đơn) sang cách mới: chỉ giữ cờ của nước có món đã đặt */
function migrateFlags() {
  const g = G();
  if (g.v >= 2) return false;
  /* Thời quốc kỳ theo mốc chỉ có món Việt: cờ nước khác (Nhật Bản…) là cờ theo mốc → bỏ,
     trừ khi đơn ghi kèm thật sự có món của nước đó */
  const keep = g.flg.filter((r) => coDishes(r[0]).length).map((r) => {
    const o = S.orders.find((x) => x.code === r[2]);
    const it = o && (o.items || []).map((i) => byId(i.id)).find((d) => d && d.co === r[0]);
    const d = it || (r[0] === 'VN' ? coDishes('VN')[0] : null);
    return d ? [r[0], r[1], r[2], d.id] : null;
  }).filter(Boolean);
  g.flg = keep;
  S.orders.filter((o) => o.rw).sort((a, b) => (a.created + a.t3) - (b.created + b.t3)).forEach((o) => flagsFromOrder(o, o.created + o.t3, null));
  g.flg.sort((a, b) => a[1] - b[1]);
  g.v = 2;
  return true;
}

/* Kiểm tra đơn vừa giao (gọi mỗi giây từ checkOrders) */
function gCheckOrders() {
  const quiet = !!S.gNew;
  if (quiet) { delete S.gNew; G().seen.legacy = 1; }
  const due = S.orders.filter((o) => !o.rw && stageOf(o) === 3).sort((a, b) => (a.created + a.t3) - (b.created + b.t3));
  if (!due.length) { if (quiet) save(); return false; }
  const loud = quiet ? [] : due.slice(-3);
  let silentShp = 0;
  const all = [], last = {};
  due.forEach((o) => {
    const ev = [];
    rewardOrder(o, ev);
    if (loud.includes(o)) { all.push(...ev); return; }
    ev.forEach((e) => {
      if (e.k === 'shp') silentShp++;
      else if (e.k === 'flag' || e.k === 'level') last[e.k] = e;
      else if (e.k === 'streak') last['s' + e.kind] = e;
      else all.push(e);
    });
  });
  /* Nhiều đơn giao cùng lúc: chỉ chúc mừng quốc kỳ / cấp / mốc chuỗi mới nhất (không lặp hàng loạt) */
  if (!quiet) {
    Object.values(last).forEach((e) => {
      const dup = all.some((x) => x.k === e.k && (e.k === 'flag' || (e.k === 'level' ? x.lv >= e.lv : x.kind === e.kind && x.n >= e.n)));
      if (!dup) all.push(e);
    });
  }
  gFlush(all);
  if (silentShp) setTimeout(() => toast(t('Đã nhận {n} Shipper từ các đơn trước', { n: silentShp })), 2800);
  return true;
}

/* Điểm danh mỗi ngày (mở trang) */
let gDay = '';
function gDaily() {
  const d = dayKey();
  if (d === gDay) return;
  gDay = d;
  const ev = [];
  addDay('l', d, now(), ev);
  checkAch(ev);
  gFlush(ev);
}
function gMark(what) {
  if (what === 'col') { const m = msDay(); if (!m.c) { m.c = 1; save(); } }
}
function claimMission(id) {
  const m = MISSIONS.find((x) => x.id === id);
  if (!m || m.val() < m.goal) return;
  const ev = [];
  if (!addLog(misId(m), m.xp, m.xu, now(), ev)) return;
  checkAch(ev);
  toast(t('Nhận thưởng: +{x} XP · +{c} Xu', { x: m.xp, c: m.xu }));
  gFlush(ev, true);
}

/* ---- Hiển thị sự kiện: hiệu ứng chúc mừng & thông báo ---- */
const CEL = [];
let celOn = false;
function gFlush(ev, noToast) {
  save();
  if (!ev.length) { gRefresh(); return; }
  ev.forEach((e) => {
    if (e.k === 'streakUp') {
      if (!ev.some((x) => x.k === 'streak' && x.kind === e.kind)) setTimeout(() => toast(t(e.kind === 'l' ? 'Chuỗi đăng nhập {n} ngày 🔥' : 'Chuỗi đơn hàng {n} ngày 🔥', { n: e.n })), 400);
    } else if (e.k === 'ach') {
      const a = ACHS.find((x) => x.id === e.id);
      if (a && !noToast) setTimeout(() => toast(`${a.e} ${t('Thành tích mới: {n}', { n: t(a.n, { n: a.goal }) })}`), 1200);
    } else if (e.k === 'shpFull') {
      if (G().seen.all) setTimeout(() => toast(t('Bộ sưu tập Shipper đã hoàn thành – không cấp lại Shipper cũ')), 600);
      else CEL.push({ k: 'shpAll' });
    } else if (e.k === 'shpAll') CEL.push(e);
    else if (['shp', 'flag', 'level', 'streak'].includes(e.k)) CEL.push(e);
  });
  gRefresh();
  celNext();
}
function celHtml(e) {
  const btnClose = `<button class="btn btn-red" data-act="cel-next">${t('Tuyệt vời!')}</button>`;
  const rw = (xp, xu) => `<div class="cel-rw">${xp ? `<span>+${numFmt(xp)} XP</span>` : ''}${xu ? `<span>🪙 +${numFmt(xu)} ${t('Xu')}</span>` : ''}</div>`;
  if (e.k === 'shp') {
    const s = shpOf(e.to), f = e.from ? shpOf(e.from) : null;
    return `<div class="cel-k">🎉 ${t('Mở khóa Shipper mới!')}</div>
      <div class="cel-swap">${f ? `<span class="cel-old emj">${f.e}</span><span class="cel-arr">${ic('right')}</span>` : ''}<span class="cel-new emj">${s.e}</span></div>
      <div class="cel-n">${esc(shpName(s))}</div>
      <div class="cel-s">${esc(grpName(s.g))} • ${t('Mã đơn #{c}', { c: esc(e.code) })}</div>
      ${rw(e.xp, e.xu)}
      <div class="cel-acts">${btnClose}<button class="btn btn-ghost" data-act="cel-go" data-v="#/shippers">${t('Xem bộ sưu tập')}</button></div>`;
  }
  if (e.k === 'shpAll') {
    return `<div class="cel-k">👑 ${t('Hoàn thành bộ sưu tập!')}</div>
      <div class="cel-big emj">🏆</div>
      <div class="cel-s">${t('Bạn đã sở hữu toàn bộ {n} Shipper. Từ nay không cấp lại Shipper cũ.', { n: SHIPPERS.length })}</div>
      <div class="cel-acts">${btnClose}</div>`;
  }
  if (e.k === 'flag') {
    const f = FLAG_BY.get(e.c), d = byId(e.dish);
    return `<div class="cel-k">🏁 ${t('Quốc kỳ mới!')}</div>
      <div class="cel-big emj flag">${f.f}</div>
      <div class="cel-n">${esc(nx(f.n))}</div>
      <div class="cel-s">${d ? t('Mở khóa nhờ món {d}', { d: `${d.emoji} ${esc(dName(d))}` }) : `${f.de} ${esc(nx(f.dn))}`}</div>
      <div class="cel-acts">${btnClose}<button class="btn btn-ghost" data-act="cel-go" data-v="#/flags">${t('Xem quốc kỳ')}</button></div>`;
  }
  if (e.k === 'level') {
    const nt = titleAt(e.lv);
    return `<div class="cel-k">⬆️ ${t('Lên cấp!')}</div>
      <div class="cel-lv"><span>${t('Cấp')}</span><b>${e.lv}</b></div>
      <div class="cel-n">${esc(titleOf(e.lv))}</div>
      ${nt ? `<div class="cel-s">🎖️ ${t('Danh hiệu mới')}</div>` : ''}
      ${rw(0, e.xu)}
      <div class="cel-acts">${btnClose}<button class="btn btn-ghost" data-act="cel-go" data-v="#/level">${t('Xem cấp độ')}</button></div>`;
  }
  if (e.k === 'streak') {
    return `<div class="cel-k">${t(e.kind === 'l' ? 'Chuỗi đăng nhập' : 'Chuỗi đơn hàng')}</div>
      <div class="cel-big"><span class="fire">🔥</span></div>
      <div class="cel-n">${t('{n} ngày liên tiếp!', { n: e.n })}</div>
      ${rw(e.xp, e.xu)}
      <div class="cel-acts">${btnClose}<button class="btn btn-ghost" data-act="cel-go" data-v="#/streak">${t('Xem chuỗi ngày')}</button></div>`;
  }
  return '';
}
function celNext() {
  if (celOn) return;
  if ($('#modal-root .mo:not(.out)')) { setTimeout(celNext, 800); return; }
  const e = CEL.shift();
  if (!e) return;
  const html = celHtml(e);
  if (!html) { celNext(); return; }
  if (e.k === 'shpAll') { G().seen.all = 1; save(); }
  celOn = true;
  modal(`<div class="cel cel-${e.k}">${html}</div>`, 'cel-mo', () => { celOn = false; setTimeout(celNext, 260); });
  if (e.k !== 'level') confetti();
}

/* Cập nhật các khối đang hiển thị (không vẽ lại cả trang) */
function gRefresh() {
  const r = curRoute || '';
  if (['#/', '#/account', '#/shippers', '#/flags', '#/level', '#/streak', '#/missions'].includes(r)) {
    const y = window.scrollY;
    if (r === '#/') { const box = $('#gSum'); if (box) box.outerHTML = gSumHtml(false); }
    else { render(true); window.scrollTo(0, y); }
  }
  navKey = '';
  renderNav(r);
}

/* ---------- Giao diện trò chơi: hồ sơ, bộ sưu tập Shipper, quốc kỳ, cấp độ, chuỗi ngày, nhiệm vụ ---------- */
Object.assign(UI, { shpTab: 'all', shpOwn: 'all', shpG: 'all', shpQ: '', flgTab: 'all', flgOwn: 'all', flgQ: '', stTab: 'l', stMon: 0 });
const pctOf = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const bar = (p, cls = '') => `<span class="pbar ${cls}"><i style="width:${clamp(p, 0, 100)}%"></i></span>`;

/* Khối tóm tắt trên Trang chủ & hồ sơ trong Tài khoản */
function gSumHtml(full) {
  const lv = levelInfo(), ls = streakOf(G().ld), os = streakOf(G().od);
  const se = curShipper(), s = se ? shpOf(se) : null, f = curFlag();
  const ready = misReady();
  const menu = full ? `<div class="gs-menu">
      ${[['#/shippers', '🧺', t('Bộ sưu tập Shipper'), `${shpCount()}/${SHIPPERS.length}`],
         ['#/flags', '🏁', t('Bộ sưu tập quốc kỳ'), `${pctOf(flgCount(), FLAGS.length)}%`],
         ['#/level', '⭐', t('Cấp độ'), t('Cấp {n}', { n: lv.lv })],
         ['#/streak', '🔥', t('Chuỗi ngày'), t('{n} ngày', { n: ls.cur })],
         ['#/missions', '🎯', t('Nhiệm vụ & thành tích'), ready ? `<span class="badge">${ready}</span>` : '']]
        .map(([h, e, n, v]) => `<button class="gs-row" data-go="${h}"><span class="gs-re">${e}</span><span class="gs-rn">${n}</span><span class="gs-rv">${v}</span>${ic('right')}</button>`).join('')}
    </div>` : '';
  return `<section class="gsum stg${full ? ' full' : ''}" id="gSum" style="--d:30ms">
    ${full ? `<h2 class="gs-h">${t('Hồ sơ tài khoản')}</h2>` : ''}
    <button class="gs-top" data-go="#/level">
      <span class="gs-av emj${se ? '' : ' none'}">${se || '🛵'}</span>
      <span class="gs-who">
        <span class="gs-lv"><b>${t('Cấp {n}', { n: lv.lv })}</b> · ${esc(titleOf(lv.lv))}</span>
        ${bar(lv.pct)}
        <span class="gs-xp">${numFmt(lv.cur)} / ${numFmt(lv.need)} XP · ${t('Tổng {n} XP', { n: numFmt(lv.total) })}</span>
      </span>
    </button>
    ${full ? `<div class="gs-cur">${s ? `${t('Shipper hiện tại')}: <b>${esc(shpName(s))}</b>` : t('Hoàn thành đơn đầu tiên để nhận Shipper')}</div>` : ''}
    <div class="gs-chips">
      <button class="gs-c" data-go="#/level"><b>🪙 ${numFmt(xuTotal())}</b><span>${t('Xu')}</span></button>
      <button class="gs-c" data-go="#/streak"><b><span class="fire${ls.cur ? '' : ' off'}">🔥</span>${ls.cur}<small>/${os.cur}</small></b><span>${t('Chuỗi ngày')}</span></button>
      <button class="gs-c" data-go="#/shippers"><b class="emj">${se || '❔'}</b><span>${t('Shipper')}</span></button>
      <button class="gs-c" data-go="#/flags"><b class="emj">${f ? f.f : '🏳️'}</b><span>${t('Quốc kỳ')}</span></button>
    </div>
    ${!full && ready ? `<button class="gs-mis" data-go="#/missions">🎯 ${t('{n} nhiệm vụ đã xong – nhận thưởng', { n: ready })} ${ic('right')}</button>` : ''}
    ${menu}
  </section>`;
}

/* Tìm kiếm: gõ có dấu thì khớp đúng dấu ("phở" ≠ "phô"), gõ không dấu thì khớp mọi dấu */
function qMatch(q, list) {
  const raw = String(q || '').normalize('NFC').toLowerCase().trim();
  if (!raw) return true;
  const plain = norm(raw), strict = raw !== plain;
  return list.some((x) => (strict ? String(x).normalize('NFC').toLowerCase().includes(raw) : norm(x).includes(plain)));
}

/* ---- Bộ sưu tập Shipper ---- */
function shpOwnedMap() { const m = new Map(); G().shp.forEach((r) => m.set(emojiKey(r[0]), r)); return m; }
function shpList() {
  const own = shpOwnedMap(), q = UI.shpQ.trim();
  return SHIPPERS.filter((s) => (UI.shpG === 'all' || s.g === UI.shpG)
    && (UI.shpOwn === 'all' || (UI.shpOwn === 'own') === own.has(s.k))
    && (qMatch(q, s.n) || (!!q && emojiKey(q) === s.k)));
}
function shpGridHtml() {
  const own = shpOwnedMap(), list = shpList(), cur = emojiKey(curShipper());
  if (!list.length) return `<div class="empty-mini">${t('Không tìm thấy Shipper phù hợp')}</div>`;
  return `<div class="shp-grid">${list.map((s, i) => {
    const o = own.get(s.k);
    return `<button class="shp${o ? ' own' : ''}${s.k === cur ? ' cur' : ''}" data-act="shp-open" data-v="${esc(s.k)}" style="--d:${Math.min(i, 24) * 18}ms" aria-label="${esc(shpName(s))}">
      <span class="shp-e emj">${s.e}</span><span class="shp-n">${esc(nx(s.n))}</span>${o ? '' : `<span class="shp-lock">${ic('lock')}</span>`}
    </button>`;
  }).join('')}</div>`;
}
function vShippers() {
  const own = shpOwnedMap(), n = own.size, tot = SHIPPERS.length;
  const se = curShipper(), s = se ? shpOf(se) : null;
  const gChips = [['all', '✨', t('Tất cả'), n, tot]].concat(SHP_GROUPS.map((g) => {
    const all = SHIPPERS.filter((x) => x.g === g[0]);
    return [g[0], g[1], t(g[2]), all.filter((x) => own.has(x.k)).length, all.length];
  }));
  const hist = G().shp.slice().reverse();
  return `${topbar(t('Bộ sưu tập Shipper'))}
  <div class="${pageCls()}">
    <section class="gx-hero">
      <div class="gx-big emj${s ? '' : ' none'}">${s ? s.e : '🛵'}</div>
      <div class="gx-info">
        <div class="gx-k">${t('Shipper hiện tại')}</div>
        <div class="gx-n">${s ? esc(shpName(s)) : t('Chưa có Shipper')}</div>
        ${bar(pctOf(n, tot))}
        <div class="gx-st"><span>✅ ${t('Đã sở hữu')}: <b>${n}</b></span><span>🔒 ${t('Chưa sở hữu')}: <b>${tot - n}</b></span><span>${pctOf(n, tot)}%</span></div>
      </div>
    </section>
    <div class="seg" role="tablist">
      <button class="seg-b ${UI.shpTab === 'all' ? 'on' : ''}" data-act="shp-tab" data-v="all">${t('Bộ sưu tập')}</button>
      <button class="seg-b ${UI.shpTab === 'hist' ? 'on' : ''}" data-act="shp-tab" data-v="hist">${t('Lịch sử')} <span class="n">${hist.length}</span></button>
    </div>
    ${UI.shpTab === 'hist' ? (hist.length ? `<div class="hist">${hist.map((r, i) => {
      const x = shpOf(r[0]), prev = G().shp[G().shp.length - 2 - i];
      return `<div class="hrow"><span class="h-sw emj">${prev ? `<span class="h-old">${prev[0]}</span>${ic('right')}` : ''}<b>${x.e}</b></span>
        <span class="h-b"><b>${esc(shpName(x))}</b><small>${dateTime(r[1])} • ${r[2] ? `<a data-go="#/order/${esc(r[2])}">#${esc(r[2])}</a>` : ''}</small></span></div>`;
    }).join('')}</div>` : emptyBox('🛵', t('Chưa có Shipper nào'), t('Hoàn thành đơn hàng để mở khóa Shipper ngẫu nhiên.')))
    : `<form class="search search-pg gx-search" id="shpForm" role="search" autocomplete="off">
        <span class="search-ic">${ic('search')}</span>
        <input id="shpQ" type="search" placeholder="${esc(t('Tìm Shipper…'))}" value="${esc(UI.shpQ)}" aria-label="${esc(t('Tìm Shipper…'))}">
      </form>
      <div class="chips-row">${[['all', t('Tất cả')], ['own', t('Đã sở hữu')], ['lock', t('Chưa sở hữu')]].map(([k, l]) => `<button class="chip ${UI.shpOwn === k ? 'on' : ''}" data-act="shp-own" data-v="${k}">${l}</button>`).join('')}</div>
      <div class="chips-row">${gChips.map(([k, e, l, a, b]) => `<button class="chip ${UI.shpG === k ? 'on' : ''}" data-act="shp-g" data-v="${k}">${e} ${l} <small>${a}/${b}</small></button>`).join('')}</div>
      <div id="shpGrid">${shpGridHtml()}</div>`}
  </div>${footer()}`;
}
function openShipper(k) {
  const s = SHP_BY.get(k);
  if (!s) return;
  const r = shpOwnedMap().get(k);
  modal(`<button class="m-x" data-act="close-modal" aria-label="${esc(t('Đóng'))}">${ic('x')}</button>
    <div class="det ${r ? '' : 'lock'}"><div class="det-e emj">${s.e}</div>
      <div class="det-n">${esc(shpName(s))}</div><div class="det-g">${esc(grpName(s.g))}</div>
      ${r ? `<div class="det-i">🔓 ${t('Mở khóa lúc {t}', { t: dateTime(r[1]) })}</div>${r[2] ? `<div class="det-i">🧾 ${t('Đơn mở khóa')}: <a data-act="cel-go" data-v="#/order/${esc(r[2])}">#${esc(r[2])}</a></div>` : ''}${emojiKey(curShipper()) === k ? `<div class="det-tag">⭐ ${t('Shipper hiện tại')}</div>` : ''}`
        : `<div class="det-i">🔒 ${t('Chưa mở khóa – hoàn thành đơn hàng để nhận Shipper ngẫu nhiên.')}</div>`}
    </div>`);
}

/* ---- Bộ sưu tập quốc kỳ ---- */
function flgOwnedMap() { const m = new Map(); G().flg.forEach((r) => m.set(r[0], r)); return m; }
function flgList() {
  const own = flgOwnedMap(), q = UI.flgQ.trim();
  return FLAGS.filter((f) => (UI.flgOwn === 'all' || (UI.flgOwn === 'own') === own.has(f.c))
    && (qMatch(q, f.n.concat(f.dn)) || f.c.toLowerCase() === q.toLowerCase() || (!!q && q === f.f)));
}
/* Món ăn của nước: đã có món → tên món; chưa có → "Đang cập nhật" */
function flgDishHtml(f) {
  const ds = coDishes(f.c);
  if (!ds.length) return `<small class="flg-soon">🕒 ${t('Đang cập nhật')}</small>`;
  const nat = ds.find((d) => norm(d.name).includes(norm(f.dn[0]))) || ds[0];
  return `<small>${nat.emoji} ${esc(dName(nat))}${ds.length > 1 ? ` · ${t('{n} món', { n: ds.length })}` : ''}</small>`;
}
const flgLockText = (f) => (coDishes(f.c).length ? t('Đặt món {c} để mở khóa', { c: nx(f.n) }) : t('Chưa có món – đang cập nhật'));
function flgGridHtml() {
  const own = flgOwnedMap(), list = flgList();
  if (!list.length) return `<div class="empty-mini">${t('Không tìm thấy quốc kỳ phù hợp')}</div>`;
  return `<div class="flg-grid">${list.map((f, i) => {
    const o = own.get(f.c), has = coDishes(f.c).length > 0;
    return `<button class="flg${o ? ' own' : ''}${has ? '' : ' soon'}" data-act="flg-open" data-v="${f.c}" style="--d:${Math.min(i, 20) * 22}ms">
      <span class="flg-f emj">${f.f}</span>
      <span class="flg-b"><b>${esc(nx(f.n))}</b>${flgDishHtml(f)}
      <small class="flg-m">${o ? `🔓 ${dateTime(o[1])}` : `🔒 ${esc(flgLockText(f))}`}</small></span>
    </button>`;
  }).join('')}</div>`;
}
function vFlags() {
  const own = flgOwnedMap(), n = own.size, tot = FLAGS.length;
  const avail = FLAGS.filter((f) => coDishes(f.c).length);
  const next = avail.find((f) => !own.has(f.c)), cf = curFlag();
  const hist = G().flg.slice().reverse();
  return `${topbar(t('Bộ sưu tập quốc kỳ'))}
  <div class="${pageCls()}">
    <section class="gx-hero">
      <div class="gx-ring" style="--p:${pctOf(n, tot)}"><span>${pctOf(n, tot)}%</span></div>
      <div class="gx-info">
        <div class="gx-k">${t('Hoàn thành bộ sưu tập')}</div>
        <div class="gx-n">${n} / ${tot} ${t('quốc kỳ')}</div>
        <div class="gx-st"><span>${t('Quốc kỳ hiện tại')}: <b class="emj">${cf ? cf.f : '—'}</b></span><span>🍽️ ${t('{n} nước đã có món', { n: avail.length })}</span></div>
        ${n >= tot ? `<div class="gx-next">🌐 ${t('Đã sưu tầm đủ quốc kỳ!')}</div>`
          : next ? `<button class="gx-next gx-go" data-act="co" data-v="${next.c}"><span class="emj gray">${next.f}</span> ${esc(t('Đặt món {c} để mở khóa', { c: nx(next.n) }))} ${ic('right')}</button>`
          : `<div class="gx-next">🕒 ${t('Món ăn các nước khác đang cập nhật – quay lại sau nhé!')}</div>`}
      </div>
    </section>
    <div class="seg" role="tablist">
      <button class="seg-b ${UI.flgTab === 'all' ? 'on' : ''}" data-act="flg-tab" data-v="all">${t('Bộ sưu tập')}</button>
      <button class="seg-b ${UI.flgTab === 'hist' ? 'on' : ''}" data-act="flg-tab" data-v="hist">${t('Lịch sử')} <span class="n">${hist.length}</span></button>
    </div>
    ${UI.flgTab === 'hist' ? (hist.length ? `<div class="hist">${hist.map((r) => { const f = FLAG_BY.get(r[0]); return `<div class="hrow"><span class="h-sw emj"><b>${f.f}</b></span>
        <span class="h-b"><b>${esc(nx(f.n))}</b><small>${dateTime(r[1])}${byId(r[3]) ? ` • ${byId(r[3]).emoji} ${esc(dName(byId(r[3])))}` : ''}${r[2] ? ` • <a data-go="#/order/${esc(r[2])}">#${esc(r[2])}</a>` : ''}</small></span></div>`; }).join('')}</div>`
      : emptyBox('🏁', t('Chưa có quốc kỳ nào'), t('Đặt món của một nước và nhận hàng thành công để mở khóa quốc kỳ nước đó.')))
    : `<form class="search search-pg gx-search" id="flgForm" role="search" autocomplete="off">
        <span class="search-ic">${ic('search')}</span>
        <input id="flgQ" type="search" placeholder="${esc(t('Tìm quốc gia, món ăn…'))}" value="${esc(UI.flgQ)}" aria-label="${esc(t('Tìm quốc gia, món ăn…'))}">
      </form>
      <div class="chips-row">${[['all', t('Tất cả')], ['own', t('Đã mở khóa')], ['lock', t('Chưa mở khóa')]].map(([k, l]) => `<button class="chip ${UI.flgOwn === k ? 'on' : ''}" data-act="flg-own" data-v="${k}">${l}</button>`).join('')}</div>
      <div id="flgGrid">${flgGridHtml()}</div>`}
  </div>${footer()}`;
}
function openFlag(c) {
  const f = FLAG_BY.get(c);
  if (!f) return;
  const r = flgOwnedMap().get(c), ds = coDishes(c), d = r && byId(r[3]);
  modal(`<button class="m-x" data-act="close-modal" aria-label="${esc(t('Đóng'))}">${ic('x')}</button>
    <div class="det ${r ? '' : 'lock'}"><div class="det-e emj">${f.f}</div>
      <div class="det-n">${esc(nx(f.n))}</div><div class="det-g">${ds.length ? `${t('Món ăn')}: ${esc(ds.slice(0, 3).map(dName).join(', '))}${ds.length > 3 ? '…' : ''}` : `🕒 ${t('Món ăn')}: ${t('Đang cập nhật')}`}</div>
      ${r ? `<div class="det-i">🔓 ${t('Mở khóa lúc {t}', { t: dateTime(r[1]) })}</div>${d || r[2] ? `<div class="det-i">🍽️ ${d ? `${d.emoji} ${esc(dName(d))}` : ''}${d && r[2] ? ' • ' : ''}${r[2] ? `<a data-act="cel-go" data-v="#/order/${esc(r[2])}">#${esc(r[2])}</a>` : ''}</div>` : ''}`
        : `<div class="det-i">🔒 ${esc(flgLockText(f))}</div>`}
      ${ds.length ? `<button class="btn btn-red det-b" data-act="co" data-v="${f.c}"><span class="emj">${f.f}</span> ${t('Xem món {c}', { c: esc(nx(f.n)) })}</button>` : ''}
    </div>`);
}

/* ---- Cấp độ ---- */
function logLabel(r) {
  const [id] = r, p = id.split(':');
  if (p[0] === 'o') return `🛵 ${t('Đơn #{c}', { c: esc(p.slice(1).join(':')) })}`;
  if (p[0] === 'm') { const m = MISSIONS.find((x) => x.id === p[2]); return `${m ? m.e : '🎯'} ${t('Nhiệm vụ')}: ${m ? t(m.n, { n: m.goal }) : ''}`; }
  if (p[0] === 'a') { const a = ACHS.find((x) => x.id === p[1]); return a ? `${a.e} ${t('Thành tích')}: ${t(a.n, { n: a.goal })}` : `🏅 ${t('Thành tích')}`; }
  if (p[0] === 's') return `🔥 ${t(p[1] === 'l' ? 'Chuỗi đăng nhập {n} ngày' : 'Chuỗi đơn hàng {n} ngày', { n: p[3] })}`;
  if (p[0] === 'l') return `⬆️ ${t('Lên cấp {n}', { n: p[1] })}`;
  return esc(id);
}
function vLevel() {
  const lv = levelInfo(), nt = TITLES.find((r) => r[0] > lv.lv);
  const ups = G().log.filter((r) => r[0].startsWith('l:')).slice().reverse();
  const recent = G().log.slice(-30).reverse();
  return `${topbar(t('Cấp độ'))}
  <div class="${pageCls()}">
    <section class="lv-card">
      <div class="lv-badge"><span>${t('Cấp')}</span><b>${lv.lv}</b></div>
      <div class="lv-t">${esc(titleOf(lv.lv))}</div>
      ${bar(lv.pct, 'big')}
      <div class="lv-x"><span>${numFmt(lv.cur)} / ${numFmt(lv.need)} XP</span><span>${t('Tổng {n} XP', { n: numFmt(lv.total) })}</span></div>
      <div class="lv-need">${t('Cần thêm {x} XP để lên cấp {n}', { x: numFmt(lv.need - lv.cur), n: lv.lv + 1 })}</div>
      <div class="lv-stats"><div><b>🪙 ${numFmt(xuTotal())}</b><span>${t('Xu')}</span></div><div><b>${numFmt(lv.total)}</b><span>XP</span></div><div><b>${ordersDone()}</b><span>${t('Đơn đã giao')}</span></div></div>
    </section>
    <section class="sec"><h2 class="gx-h">🎁 ${t('Phần thưởng cấp tiếp theo')}</h2>
      <div class="rw-card"><span class="rw-lv">${t('Cấp {n}', { n: lv.lv + 1 })}</span><span class="rw-it">🪙 +${numFmt(lvReward(lv.lv + 1))} ${t('Xu')}</span>${titleAt(lv.lv + 1) ? `<span class="rw-it">🎖️ ${esc(nx(titleAt(lv.lv + 1).slice(1)))}</span>` : ''}</div>
      ${nt ? `<p class="muted gx-p">${t('Danh hiệu kế tiếp: {n} (cấp {l})', { n: esc(nx(nt.slice(1))), l: nt[0] })}</p>` : ''}
    </section>
    <section class="sec"><h2 class="gx-h">⚡ ${t('Cách nhận XP')}</h2>
      <div class="how">
        <div><b>🛵 ${t('Hoàn thành đơn hàng')}</b><span>+${XP_ORDER} XP + ${XP_DISH} XP/${t('món')} · 🪙 +${XU_ORDER}</span></div>
        <div><b>🎯 ${t('Hoàn thành nhiệm vụ')}</b><span>+10 – 60 XP</span></div>
        <div><b>🏅 ${t('Đạt thành tích')}</b><span>+50 – 2.000 XP</span></div>
        <div><b>🔥 ${t('Giữ chuỗi ngày')}</b><span>+30 – 1.000 XP</span></div>
      </div>
    </section>
    <section class="sec"><h2 class="gx-h">🎖️ ${t('Danh hiệu')}</h2>
      <div class="titles">${TITLES.map((r) => `<div class="ttl${r[0] <= lv.lv ? ' on' : ''}"><span>${t('Cấp {n}', { n: r[0] })}</span><b>${esc(nx(r.slice(1)))}</b>${r[0] <= lv.lv ? ic('check') : ''}</div>`).join('')}</div>
    </section>
    <section class="sec"><h2 class="gx-h">📈 ${t('Lịch sử lên cấp')}</h2>
      ${ups.length ? `<div class="hist">${ups.map((r) => `<div class="hrow"><span class="h-sw"><b class="lvb">${r[0].slice(2)}</b></span><span class="h-b"><b>${t('Lên cấp {n}', { n: r[0].slice(2) })} · ${esc(titleOf(Number(r[0].slice(2))))}</b><small>${dateTime(r[3])} • 🪙 +${numFmt(r[2])} ${t('Xu')}</small></span></div>`).join('')}</div>`
        : `<div class="empty-mini">${t('Chưa lên cấp lần nào – hoàn thành đơn hàng để nhận XP nhé!')}</div>`}
    </section>
    <section class="sec"><h2 class="gx-h">🧾 ${t('Lịch sử XP & Xu')}</h2>
      ${recent.length ? `<div class="xlog">${recent.map((r) => `<div class="xl"><span>${logLabel(r)}</span><span class="xl-v">${r[1] ? `+${numFmt(r[1])} XP` : ''}${r[1] && r[2] ? ' · ' : ''}${r[2] ? `+${numFmt(r[2])} ${t('Xu')}` : ''}</span><small>${dateTime(r[3])}</small></div>`).join('')}</div>`
        : `<div class="empty-mini">${t('Chưa có hoạt động nào')}</div>`}
    </section>
  </div>${footer()}`;
}

/* ---- Chuỗi ngày ---- */
function calHtml(days, off) {
  const set = new Set(days), today = dayKey();
  const base = new Date(); base.setDate(1); base.setMonth(base.getMonth() + off);
  const y = base.getFullYear(), m = base.getMonth();
  let title = `${m + 1}/${y}`, wd = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];
  try {
    title = new Intl.DateTimeFormat(loc(), { month: 'long', year: 'numeric' }).format(base);
    const f = new Intl.DateTimeFormat(loc(), { weekday: 'narrow' });
    wd = [...Array(7)].map((_, i) => f.format(new Date(2024, 0, 1 + i)));
  } catch (e) { /* dùng mặc định */ }
  const first = (new Date(y, m, 1).getDay() + 6) % 7, nd = new Date(y, m + 1, 0).getDate();
  let cells = '';
  for (let i = 0; i < first; i++) cells += '<span class="cd e"></span>';
  let cnt = 0;
  for (let d = 1; d <= nd; d++) {
    const k = dayKey(new Date(y, m, d, 12).getTime()), on = set.has(k);
    if (on) cnt++;
    cells += `<span class="cd${on ? ' on' : ''}${k === today ? ' today' : ''}${k > today ? ' fut' : ''}" title="${k}">${on ? '<i>🔥</i>' : ''}<b>${d}</b></span>`;
  }
  return `<div class="cal">
    <div class="cal-h"><button class="cal-nav" data-act="st-mon" data-v="-1" aria-label="${esc(t('Tháng trước'))}">${ic('back')}</button>
      <b>${esc(title)}</b>
      <button class="cal-nav" data-act="st-mon" data-v="1" ${off >= 0 ? 'disabled' : ''} aria-label="${esc(t('Tháng sau'))}">${ic('right')}</button></div>
    <div class="cal-w">${wd.map((w) => `<span>${esc(w)}</span>`).join('')}</div>
    <div class="cal-g">${cells}</div>
    <div class="cal-f"><span><i class="lg on"></i> ${t('Đã hoàn thành')}</span><span><i class="lg"></i> ${t('Chưa hoàn thành')}</span><span>${t('{n} ngày trong tháng', { n: cnt })}</span></div>
  </div>`;
}
function vStreak() {
  const k = UI.stTab, days = k === 'l' ? G().ld : G().od, s = streakOf(days);
  const lbl = k === 'l' ? 'Chuỗi đăng nhập' : 'Chuỗi đơn hàng';
  return `${topbar(t('Chuỗi ngày'))}
  <div class="${pageCls()}">
    <div class="seg" role="tablist">
      <button class="seg-b ${k === 'l' ? 'on' : ''}" data-act="st-tab" data-v="l">📅 ${t('Chuỗi đăng nhập')}</button>
      <button class="seg-b ${k === 'o' ? 'on' : ''}" data-act="st-tab" data-v="o">🛵 ${t('Chuỗi đơn hàng')}</button>
    </div>
    <section class="st-hero${s.cur ? ' lit' : ''}">
      <div class="st-fire"><span class="fire${s.cur ? '' : ' off'}">🔥</span></div>
      <div class="st-n"><b>${s.cur}</b><span>${t('ngày liên tiếp')}</span></div>
      <div class="st-sub">${t(lbl)} · ${t('Dài nhất: {n} ngày', { n: s.best })}</div>
      <div class="st-today ${s.done ? 'ok' : ''}">${s.done ? `✅ ${t('Hôm nay đã hoàn thành')}` : `⏳ ${t(k === 'l' ? 'Hôm nay chưa điểm danh' : 'Hôm nay chưa có đơn giao thành công')}`}</div>
    </section>
    ${calHtml(days, UI.stMon)}
    <section class="sec"><h2 class="gx-h">🎁 ${t('Phần thưởng chuỗi')}</h2>
      <div class="srw">${STREAK_MS.map((m) => {
        const got = s.runStart && hasLog(`s:${k}:${s.runStart}:${m}`);
        return `<div class="sr${got ? ' got' : ''}"><span class="sr-d">🔥 ${t('{n} ngày', { n: m })}</span><span class="sr-r">+${m * 10} XP · 🪙 +${m * 5}</span><span class="sr-s">${got ? `${ic('check')} ${t('Đã nhận')}` : t('Còn {n} ngày', { n: Math.max(0, m - s.cur) })}</span></div>`;
      }).join('')}</div>
      <p class="muted gx-p">${t('Phần thưởng tính lại từ đầu khi chuỗi bị ngắt.')}</p>
    </section>
  </div>${footer()}`;
}

/* ---- Nhiệm vụ & thành tích ---- */
function vMissions() {
  const done = ACHS.filter((a) => hasLog('a:' + a.id)).length;
  return `${topbar(t('Nhiệm vụ & thành tích'))}
  <div class="${pageCls()}">
    <section class="sec" style="margin-top:16px"><div class="sec-h"><h2 class="gx-h">🎯 ${t('Nhiệm vụ hôm nay')}</h2><span class="muted">${t('Làm mới lúc 0:00')}</span></div>
      <div class="mis">${MISSIONS.map((m) => {
        const v = Math.min(m.val(), m.goal), claimed = hasLog(misId(m)), ok = v >= m.goal;
        return `<div class="mi${claimed ? ' got' : ok ? ' ready' : ''}"><span class="mi-e">${m.e}</span>
          <span class="mi-b"><b>${t(m.n, { n: m.goal })}</b>${bar(pctOf(v, m.goal))}<small>${v}/${m.goal} · +${m.xp} XP · 🪙 +${m.xu}</small></span>
          ${claimed ? `<span class="mi-ok">${ic('check')} ${t('Đã nhận')}</span>` : `<button class="btn btn-sm ${ok ? 'btn-red' : 'btn-soft'}" data-act="mis-claim" data-v="${m.id}" ${ok ? '' : 'disabled'}>${t('Nhận')}</button>`}</div>`;
      }).join('')}</div>
    </section>
    <section class="sec"><div class="sec-h"><h2 class="gx-h">🏅 ${t('Thành tích')}</h2><span class="muted">${done}/${ACHS.length}</span></div>
      <div class="achs">${ACHS.map((a) => {
        const r = G().log.find((x) => x[0] === 'a:' + a.id), v = Math.min(a.val(), a.goal);
        return `<div class="ach${r ? ' got' : ''}"><span class="ach-e">${a.e}</span>
          <span class="ach-b"><b>${t(a.n, { n: a.goal })}</b><small>${t(a.d, { n: a.goal })}</small>
          ${r ? `<small class="ach-d">🔓 ${dateTime(r[3])}</small>` : `${bar(pctOf(v, a.goal))}<small>${v}/${a.goal}</small>`}</span>
          <span class="ach-r">${a.xp ? `+${numFmt(a.xp)} XP` : ''}<small>🪙 +${numFmt(a.xu)}</small></span></div>`;
      }).join('')}</div>
    </section>
  </div>${footer()}`;
}

/* ---- Xóa dữ liệu (cần xác nhận) ---- */
function askWipe() {
  alertBox(t('Xóa toàn bộ dữ liệu?'),
    esc(t('Giỏ hàng, đơn hàng, Shipper, quốc kỳ, cấp độ, Xu và chuỗi ngày trên máy này sẽ bị xóa vĩnh viễn.')),
    `<button class="btn btn-soft" data-act="close-modal">${t('Hủy')}</button><button class="btn btn-red" data-act="wipe-yes">${ic('trash')} ${t('Xóa dữ liệu')}</button>`);
}
function doWipe() {
  closeModal(true);
  const keep = { vid: S.vid, visitDone: S.visitDone, lastCount: S.lastCount };
  try { localStorage.removeItem(KEY); localStorage.removeItem(KEY + '.bak'); } catch (e) { /* bỏ qua */ }
  S = Object.assign(clone(DEF), keep);
  S.g = newG();
  CEL.length = 0; celOn = false; UI.q = ''; gDay = '';
  save();
  try { writeData('__orders.json', []); writeData('__generic.json', null); } catch (e) { /* bỏ qua */ }
  syncSwData();
  navKey = '';
  gDaily();
  goHome();
  updateBadges();
  setTimeout(() => toast(t('Đã xóa toàn bộ dữ liệu')), 300);
}

/* Tìm kiếm trong bộ sưu tập: lọc ngay khi gõ, giữ con trỏ trong ô */
document.addEventListener('input', (e) => {
  if (e.target.id === 'shpQ') { UI.shpQ = e.target.value; const g = $('#shpGrid'); if (g) g.innerHTML = shpGridHtml(); }
  if (e.target.id === 'flgQ') { UI.flgQ = e.target.value; const g = $('#flgGrid'); if (g) g.innerHTML = flgGridHtml(); }
});
document.addEventListener('submit', (e) => {
  if (e.target.id === 'shpForm' || e.target.id === 'flgForm') { e.preventDefault(); const i = e.target.querySelector('input'); if (i) i.blur(); }
});

/* ---------- Nội dung 3 trang: Hướng dẫn · Quyền riêng tư · Điều khoản ----------
   Mỗi đoạn là mảng 6 ngôn ngữ: [Tiếng Việt, English, 日本語, 한국어, 中文, ภาษาไทย]
   {L:…}     → chèn đúng tên nút đang hiện trên giao diện (in đậm, tự đổi theo ngôn ngữ)
   {G}       → liên kết GitHub của người làm trang
   {P}       → liên kết tới trang Quyền riêng tư                                          */
const DOC_DATE = new Date(2026, 10, 30);
const DOC_GH = 'https://github.com/logue24';
const DOCS = {
  guide: {
    e: '📖',
    h: ['Hướng dẫn sử dụng', 'User guide', '使い方ガイド', '이용 가이드', '使用指南', 'คู่มือการใช้งาน'],
    sub: ['Cách dùng từng tính năng', 'How every feature works', '各機能の使い方', '기능별 사용법', '各功能的用法', 'วิธีใช้แต่ละฟีเจอร์'],
    d: ['Giao Ăn Ngon là trò chơi giả lập đặt đồ ăn: bạn xem món, chọn món, đặt hàng và theo dõi shipper như thật, nhưng không có giao hàng thật và không mất tiền thật. Dưới đây là cách dùng từng phần.',
      'Giao Ăn Ngon is a food-ordering simulation game: browse dishes, place orders and follow your shipper just like the real thing — but nothing is actually delivered and no real money is spent. Here is how each part works.',
      'Giao Ăn Ngonはフードデリバリーのシミュレーションゲームです。料理を選んで注文し、配達員の動きを本物のように追えますが、実際の配達や支払いは一切ありません。各機能の使い方をご紹介します。',
      'Giao Ăn Ngon은 음식 주문 시뮬레이션 게임이에요. 메뉴를 고르고 주문하고 배달원을 실제처럼 따라갈 수 있지만, 실제 배달이나 결제는 전혀 없어요. 각 기능의 사용법을 안내해 드려요.',
      'Giao Ăn Ngon 是一款模拟点餐游戏：你可以浏览菜品、下单并像真的一样追踪骑手，但不会有真实配送，也不会花真钱。下面介绍各部分的用法。',
      'Giao Ăn Ngon เป็นเกมจำลองการสั่งอาหาร คุณดูเมนู สั่งอาหาร และติดตามไรเดอร์ได้เหมือนจริง แต่ไม่มีการจัดส่งจริงและไม่เสียเงินจริง ต่อไปนี้คือวิธีใช้แต่ละส่วน'],
    s: [
      { e: '🍜', h: ['Xem và tìm món', 'Browse and find dishes', '料理を探す', '메뉴 둘러보기와 검색', '浏览与搜索菜品', 'ดูและค้นหาเมนู'],
        li: [
          ['{L:Trang chủ} hiện món của quốc gia đang chọn. Vuốt ngang hàng cờ ở mục {L:Chọn quốc gia} để đổi nước, hoặc vuốt sang trái/phải ngay trên danh sách món.',
            '{L:Trang chủ} shows dishes from the selected country. Swipe the row of flags under {L:Chọn quốc gia} to switch countries, or swipe left or right on the dish list itself.',
            '{L:Trang chủ}には選んだ国の料理が表示されます。{L:Chọn quốc gia}の国旗の列を横にスワイプして国を切り替えるか、料理一覧の上で左右にスワイプしてください。',
            '{L:Trang chủ}에는 선택한 국가의 메뉴가 표시돼요. {L:Chọn quốc gia}의 국기 줄을 가로로 밀어 국가를 바꾸거나, 메뉴 목록 위에서 좌우로 밀어도 돼요.',
            '{L:Trang chủ}显示所选国家的菜品。横向滑动{L:Chọn quốc gia}中的国旗即可切换国家，也可以直接在菜品列表上左右滑动。',
            '{L:Trang chủ}แสดงเมนูของประเทศที่เลือก ปัดแถวธงใน{L:Chọn quốc gia}เพื่อเปลี่ยนประเทศ หรือปัดซ้าย/ขวาบนรายการอาหารได้เลย'],
          ['Nước ghi {L:Đang cập nhật} là nước chưa có món; món mới sẽ được bổ sung dần.',
            'Countries marked {L:Đang cập nhật} have no dishes yet; new dishes will be added over time.',
            '{L:Đang cập nhật}と表示された国にはまだ料理がありません。新しい料理は順次追加されます。',
            '{L:Đang cập nhật}로 표시된 국가는 아직 메뉴가 없어요. 새 메뉴가 차례로 추가될 예정이에요.',
            '标有{L:Đang cập nhật}的国家暂时还没有菜品，新菜品会陆续加入。',
            'ประเทศที่แสดง{L:Đang cập nhật}ยังไม่มีเมนู จะมีการเพิ่มเมนูใหม่เรื่อย ๆ'],
          ['Gõ tên món vào {L:Tìm kiếm} (có dấu hay không dấu đều được). Kết quả tìm trong món của mọi nước.',
            'Type a dish name in {L:Tìm kiếm} (Vietnamese accents are optional). Results include dishes from every country.',
            '{L:Tìm kiếm}に料理名を入力します（ベトナム語の声調記号はなくても大丈夫）。すべての国の料理から検索されます。',
            '{L:Tìm kiếm}에 메뉴 이름을 입력하세요(베트남어 성조 부호는 없어도 돼요). 모든 국가의 메뉴에서 찾아 줘요.',
            '在{L:Tìm kiếm}中输入菜名（越南语声调符号可省略），会在所有国家的菜品中查找。',
            'พิมพ์ชื่ออาหารใน{L:Tìm kiếm} (จะใส่วรรณยุกต์ภาษาเวียดนามหรือไม่ก็ได้) ผลลัพธ์จะค้นจากเมนูของทุกประเทศ'],
          ['Bấm {L:Giá: Cao đến Thấp} hoặc {L:Giá: Thấp đến Cao} ngay trên danh sách để sắp xếp; bấm lại lần nữa để bỏ sắp xếp.',
            'Tap {L:Giá: Cao đến Thấp} or {L:Giá: Thấp đến Cao} above the list to sort; tap it again to clear sorting.',
            '一覧の上の{L:Giá: Cao đến Thấp}または{L:Giá: Thấp đến Cao}をタップすると並べ替えられます。もう一度タップすると解除されます。',
            '목록 위의 {L:Giá: Cao đến Thấp} 또는 {L:Giá: Thấp đến Cao}를 누르면 정렬돼요. 한 번 더 누르면 정렬이 해제돼요.',
            '点按列表上方的{L:Giá: Cao đến Thấp}或{L:Giá: Thấp đến Cao}即可排序，再点一次可取消排序。',
            'แตะ{L:Giá: Cao đến Thấp}หรือ{L:Giá: Thấp đến Cao}เหนือรายการเพื่อเรียงลำดับ แตะอีกครั้งเพื่อยกเลิก'],
          ['Chưa biết ăn gì? Bấm {L:Chọn ngẫu nhiên} để trang chọn giúp một món.',
            'Can\'t decide? Tap {L:Chọn ngẫu nhiên} and the app will pick a dish for you.',
            '迷ったら{L:Chọn ngẫu nhiên}をタップすると、料理をひとつ選んでくれます。',
            '뭘 먹을지 모르겠다면 {L:Chọn ngẫu nhiên}을 눌러 보세요. 메뉴를 하나 골라 줘요.',
            '不知道吃什么？点按{L:Chọn ngẫu nhiên}，帮你挑一道菜。',
            'คิดไม่ออก? แตะ{L:Chọn ngẫu nhiên} แล้วระบบจะเลือกเมนูให้']
        ] },
      { e: '🛒', h: ['Chọn món và giỏ hàng', 'Choosing dishes and the cart', '料理の選択とカート', '메뉴 선택과 장바구니', '选菜与购物车', 'เลือกอาหารและตะกร้า'],
        li: [
          ['Bấm vào một món để xem chi tiết, chọn gia vị, món ăn kèm và số lượng; giá tạm tính tự cập nhật.',
            'Tap a dish to see its details and choose seasonings, side dishes and quantity; the subtotal updates automatically.',
            '料理をタップすると詳細が表示され、味付け・サイドメニュー・数量を選べます。小計は自動で更新されます。',
            '메뉴를 누르면 상세 정보가 나오고 양념, 곁들임, 수량을 고를 수 있어요. 금액은 자동으로 계산돼요.',
            '点按菜品查看详情，可选择调料、配菜和数量，小计会自动更新。',
            'แตะเมนูเพื่อดูรายละเอียด เลือกเครื่องปรุง เครื่องเคียง และจำนวน ราคารวมจะอัปเดตอัตโนมัติ'],
          ['Bấm {L:Thêm vào Giỏ hàng} để mua sau, hoặc {L:Mua ngay} để đi thẳng tới {L:Thanh toán}.',
            'Tap {L:Thêm vào Giỏ hàng} to buy later, or {L:Mua ngay} to go straight to {L:Thanh toán}.',
            'あとで買うなら{L:Thêm vào Giỏ hàng}、すぐに{L:Thanh toán}へ進むなら{L:Mua ngay}をタップします。',
            '나중에 사려면 {L:Thêm vào Giỏ hàng}, 바로 {L:Thanh toán}로 가려면 {L:Mua ngay}를 누르세요.',
            '点按{L:Thêm vào Giỏ hàng}稍后购买，或点按{L:Mua ngay}直接前往{L:Thanh toán}。',
            'แตะ{L:Thêm vào Giỏ hàng}เพื่อซื้อภายหลัง หรือ{L:Mua ngay}เพื่อไปที่{L:Thanh toán}ทันที'],
          ['Trong {L:Giỏ hàng}, đánh dấu các món muốn mua rồi bấm nút mua hàng. Bạn có thể đổi số lượng hoặc xóa món bất cứ lúc nào.',
            'In the {L:Giỏ hàng}, tick the dishes you want and tap the checkout button. You can change quantities or remove dishes at any time.',
            '{L:Giỏ hàng}で買いたい料理にチェックを入れ、購入ボタンをタップします。数量の変更や削除はいつでもできます。',
            '{L:Giỏ hàng}에서 살 메뉴를 체크하고 구매 버튼을 누르세요. 수량 변경이나 삭제는 언제든 가능해요.',
            '在{L:Giỏ hàng}中勾选要买的菜品，然后点按结算按钮。数量可随时修改，也可删除菜品。',
            'ใน{L:Giỏ hàng} ติ๊กเมนูที่ต้องการแล้วแตะปุ่มสั่งซื้อ เปลี่ยนจำนวนหรือลบเมนูได้ทุกเมื่อ']
        ] },
      { e: '🛵', h: ['Đặt hàng và theo dõi đơn', 'Ordering and tracking', '注文と配達状況', '주문과 배달 추적', '下单与追踪订单', 'สั่งซื้อและติดตามคำสั่งซื้อ'],
        li: [
          ['Ở trang {L:Thanh toán}, chọn phương thức thanh toán (mặc định là {L:Thanh toán khi nhận hàng}) rồi bấm {L:Đặt hàng}. Không có khoản tiền nào bị trừ thật.',
            'On the {L:Thanh toán} page, pick a payment method ({L:Thanh toán khi nhận hàng} by default) and tap {L:Đặt hàng}. No real money is ever charged.',
            '{L:Thanh toán}画面で支払い方法（初期設定は{L:Thanh toán khi nhận hàng}）を選び、{L:Đặt hàng}をタップします。実際にお金が引き落とされることはありません。',
            '{L:Thanh toán} 화면에서 결제 수단(기본값: {L:Thanh toán khi nhận hàng})을 고르고 {L:Đặt hàng}를 누르세요. 실제로 돈이 빠져나가지 않아요.',
            '在{L:Thanh toán}页面选择付款方式（默认{L:Thanh toán khi nhận hàng}），再点按{L:Đặt hàng}。不会扣除任何真实费用。',
            'ในหน้า{L:Thanh toán} เลือกวิธีชำระเงิน (ค่าเริ่มต้นคือ{L:Thanh toán khi nhận hàng}) แล้วแตะ{L:Đặt hàng} จะไม่มีการตัดเงินจริง'],
          ['Đơn đi qua các bước {L:Chờ xác nhận} → {L:Chờ lấy hàng} → {L:Chờ giao hàng} (có bản đồ shipper đang chạy) → {L:Giao hàng thành công}.',
            'Each order moves through {L:Chờ xác nhận} → {L:Chờ lấy hàng} → {L:Chờ giao hàng} (with a live map of your shipper) → {L:Giao hàng thành công}.',
            '注文は{L:Chờ xác nhận} → {L:Chờ lấy hàng} → {L:Chờ giao hàng}（配達員が地図上を移動）→ {L:Giao hàng thành công}の順に進みます。',
            '주문은 {L:Chờ xác nhận} → {L:Chờ lấy hàng} → {L:Chờ giao hàng}(지도에서 배달원 이동 확인) → {L:Giao hàng thành công} 순서로 진행돼요.',
            '订单依次经过{L:Chờ xác nhận} → {L:Chờ lấy hàng} → {L:Chờ giao hàng}（地图上实时显示骑手）→ {L:Giao hàng thành công}。',
            'คำสั่งซื้อจะผ่านขั้นตอน{L:Chờ xác nhận} → {L:Chờ lấy hàng} → {L:Chờ giao hàng} (มีแผนที่แสดงไรเดอร์) → {L:Giao hàng thành công}'],
          ['Rời trang {L:Thanh toán} khi chưa đặt, đơn được giữ ở {L:Đơn nháp} để tiếp tục sau.',
            'If you leave {L:Thanh toán} without ordering, your order is kept in {L:Đơn nháp} so you can finish it later.',
            '注文せずに{L:Thanh toán}を離れると、内容は{L:Đơn nháp}に保存され、あとで続きができます。',
            '주문하지 않고 {L:Thanh toán}을 나가면 {L:Đơn nháp}에 저장되어 나중에 이어서 할 수 있어요.',
            '未下单就离开{L:Thanh toán}时，订单会保存在{L:Đơn nháp}中，方便稍后继续。',
            'หากออกจากหน้า{L:Thanh toán}โดยยังไม่สั่ง คำสั่งซื้อจะถูกเก็บไว้ใน{L:Đơn nháp}เพื่อทำต่อภายหลัง'],
          ['Tab {L:Đơn hàng} gồm {L:Đang đến}, {L:Deal đã mua}, {L:Lịch sử} và {L:Đơn nháp}. Bạn có thể chia sẻ hoặc sao chép thông tin đơn.',
            'The {L:Đơn hàng} tab has {L:Đang đến}, {L:Deal đã mua}, {L:Lịch sử} and {L:Đơn nháp}. You can share or copy an order\'s details.',
            '{L:Đơn hàng}タブには{L:Đang đến}・{L:Deal đã mua}・{L:Lịch sử}・{L:Đơn nháp}があります。注文内容はシェアやコピーもできます。',
            '{L:Đơn hàng} 탭에는 {L:Đang đến}, {L:Deal đã mua}, {L:Lịch sử}, {L:Đơn nháp}이 있어요. 주문 정보를 공유하거나 복사할 수도 있어요.',
            '{L:Đơn hàng}标签包括{L:Đang đến}、{L:Deal đã mua}、{L:Lịch sử}和{L:Đơn nháp}，还可以分享或复制订单信息。',
            'แท็บ{L:Đơn hàng}มี{L:Đang đến} {L:Deal đã mua} {L:Lịch sử} และ{L:Đơn nháp} แชร์หรือคัดลอกข้อมูลคำสั่งซื้อได้']
        ] },
      { e: '🔔', h: ['Thông báo giao hàng', 'Delivery notifications', '配達通知', '배달 알림', '送达通知', 'การแจ้งเตือนการจัดส่ง'],
        li: [
          ['Trang sẽ xin quyền thông báo khi bạn mở trang hoặc đặt đơn; bạn cũng có thể bật trong {L:Cá nhân} → {L:Giao diện & thông báo}. Khi đã bật, bạn nhận tin {L:Giao hàng thành công} kể cả khi đã đóng trang.',
            'The site asks for notification permission when you open it or place an order; you can also turn it on in {L:Cá nhân} → {L:Giao diện & thông báo}. Once on, you get a {L:Giao hàng thành công} alert even after closing the page.',
            'サイトを開いたときや注文時に通知の許可を求めます。{L:Cá nhân} → {L:Giao diện & thông báo}からオンにすることもできます。オンにすると、ページを閉じた後でも{L:Giao hàng thành công}の通知が届きます。',
            '사이트를 열거나 주문할 때 알림 권한을 요청해요. {L:Cá nhân} → {L:Giao diện & thông báo}에서 켤 수도 있어요. 켜 두면 페이지를 닫은 뒤에도 {L:Giao hàng thành công} 알림을 받아요.',
            '打开网站或下单时，网站会请求通知权限；你也可以在{L:Cá nhân} → {L:Giao diện & thông báo}中开启。开启后，即使关闭页面也能收到{L:Giao hàng thành công}提醒。',
            'เว็บจะขอสิทธิ์การแจ้งเตือนเมื่อคุณเปิดเว็บหรือสั่งซื้อ หรือเปิดเองได้ใน{L:Cá nhân} → {L:Giao diện & thông báo} เมื่อเปิดแล้วจะได้รับข่าว{L:Giao hàng thành công}แม้ปิดหน้าเว็บไปแล้ว'],
          ['Trên iPhone/iPad, thông báo chỉ hoạt động khi đã thêm trang vào Màn hình chính (iOS 16.4 trở lên).',
            'On iPhone/iPad, notifications only work after adding the site to the Home Screen (iOS 16.4 or later).',
            'iPhone/iPadでは、ホーム画面に追加した場合のみ通知が使えます（iOS 16.4以降）。',
            'iPhone/iPad에서는 홈 화면에 추가한 경우에만 알림이 작동해요(iOS 16.4 이상).',
            '在 iPhone/iPad 上，需先将网站添加到主屏幕才能接收通知（iOS 16.4 及以上）。',
            'บน iPhone/iPad การแจ้งเตือนจะใช้ได้เมื่อเพิ่มเว็บไปที่หน้าจอโฮมแล้วเท่านั้น (iOS 16.4 ขึ้นไป)'],
          ['Muốn tắt hoặc lỡ chặn, hãy đổi quyền Thông báo của trang trong cài đặt trình duyệt.',
            'To turn them off, or if you blocked them by mistake, change this site\'s notification permission in your browser settings.',
            'オフにしたい場合や誤ってブロックした場合は、ブラウザの設定でこのサイトの通知の許可を変更してください。',
            '알림을 끄거나 실수로 차단했다면 브라우저 설정에서 이 사이트의 알림 권한을 바꾸세요.',
            '如需关闭，或不小心拒绝了，请在浏览器设置中更改本网站的通知权限。',
            'หากต้องการปิด หรือเผลอบล็อกไว้ ให้เปลี่ยนสิทธิ์การแจ้งเตือนของเว็บนี้ในการตั้งค่าเบราว์เซอร์']
        ] },
      { e: '🏆', h: ['Shipper, quốc kỳ và cấp độ', 'Shippers, flags and levels', 'Shipper・国旗・レベル', 'Shipper, 국기, 레벨', 'Shipper、国旗与等级', 'Shipper ธงชาติ และเลเวล'],
        li: [
          ['Mỗi đơn giao thành công mở khóa một Shipper emoji mới, không bao giờ trùng — xem trong {L:Bộ sưu tập Shipper}.',
            'Every delivered order unlocks a new Shipper emoji, never repeated — see them in your {L:Bộ sưu tập Shipper}.',
            '配達が完了するたびに、重複しない新しいShipper絵文字が解放されます。{L:Bộ sưu tập Shipper}で確認できます。',
            '배달이 완료될 때마다 겹치지 않는 새 Shipper 이모지가 열려요. {L:Bộ sưu tập Shipper}에서 확인하세요.',
            '每完成一笔送达订单，就会解锁一个不重复的新 Shipper 表情，可在{L:Bộ sưu tập Shipper}中查看。',
            'ทุกคำสั่งซื้อที่จัดส่งสำเร็จจะปลดล็อก Shipper อีโมจิใหม่ที่ไม่ซ้ำกัน ดูได้ใน{L:Bộ sưu tập Shipper}'],
          ['Quốc kỳ của một nước được mở khóa khi bạn đặt món của nước đó và nhận hàng thành công — xem trong {L:Bộ sưu tập quốc kỳ}.',
            'A country\'s flag unlocks when you order a dish from that country and it is delivered — see your {L:Bộ sưu tập quốc kỳ}.',
            'ある国の料理を注文して配達が完了すると、その国の国旗が解放されます。{L:Bộ sưu tập quốc kỳ}で確認できます。',
            '어떤 국가의 메뉴를 주문해 배달이 완료되면 그 나라 국기가 열려요. {L:Bộ sưu tập quốc kỳ}에서 확인하세요.',
            '点某个国家的菜并成功送达，就会解锁该国国旗，可在{L:Bộ sưu tập quốc kỳ}中查看。',
            'เมื่อสั่งอาหารของประเทศใดและได้รับสำเร็จ ธงของประเทศนั้นจะถูกปลดล็อก ดูได้ใน{L:Bộ sưu tập quốc kỳ}'],
          ['Mỗi đơn cộng XP và {L:Xu} để lên cấp và nhận danh hiệu mới.',
            'Each order earns XP and {L:Xu} so you can level up and unlock new titles.',
            '注文ごとにXPと{L:Xu}がもらえ、レベルが上がると新しい称号が手に入ります。',
            '주문할 때마다 XP와 {L:Xu}를 받아 레벨을 올리고 새 칭호를 얻어요.',
            '每笔订单都能获得 XP 和{L:Xu}，用来升级并解锁新称号。',
            'ทุกคำสั่งซื้อจะได้รับ XP และ{L:Xu} เพื่ออัปเลเวลและรับฉายาใหม่'],
          ['Mở trang mỗi ngày và đặt món nhiều ngày liền để giữ {L:Chuỗi ngày} 🔥; vào {L:Nhiệm vụ & thành tích} để nhận thưởng.',
            'Open the app every day and order on consecutive days to keep your {L:Chuỗi ngày} 🔥 going; visit {L:Nhiệm vụ & thành tích} to claim rewards.',
            '毎日アプリを開き、連続した日に注文して{L:Chuỗi ngày}🔥を伸ばしましょう。報酬は{L:Nhiệm vụ & thành tích}で受け取れます。',
            '매일 앱을 열고 여러 날 연속으로 주문해 {L:Chuỗi ngày} 🔥를 이어 가세요. 보상은 {L:Nhiệm vụ & thành tích}에서 받아요.',
            '每天打开应用并连续多天下单，保持{L:Chuỗi ngày}🔥；在{L:Nhiệm vụ & thành tích}中领取奖励。',
            'เปิดแอปทุกวันและสั่งอาหารหลายวันติดกันเพื่อรักษา{L:Chuỗi ngày} 🔥 แล้วไปที่{L:Nhiệm vụ & thành tích}เพื่อรับรางวัล'],
          ['{L:Xu}, XP và phần thưởng chỉ là điểm trong trò chơi, không đổi được ra tiền.',
            '{L:Xu}, XP and rewards are in-game points only and can\'t be exchanged for money.',
            '{L:Xu}・XP・報酬はゲーム内のポイントで、お金に換えることはできません。',
            '{L:Xu}, XP, 보상은 게임 속 포인트일 뿐 돈으로 바꿀 수 없어요.',
            '{L:Xu}、XP 和奖励仅是游戏内积分，不能兑换成钱。',
            '{L:Xu} XP และรางวัลเป็นเพียงแต้มในเกม แลกเป็นเงินไม่ได้']
        ] },
      { e: '⚙️', h: ['Ngôn ngữ, tiền tệ và giao diện', 'Language, currency and appearance', '言語・通貨・表示', '언어, 통화, 화면', '语言、货币与外观', 'ภาษา สกุลเงิน และหน้าตา'],
        li: [
          ['Bấm nút 🌐 trên đầu {L:Trang chủ} để mở {L:Ngôn ngữ & tiền tệ}: 6 ngôn ngữ và 6 loại tiền. Giá được quy đổi theo tỷ giá tham khảo.',
            'Tap the 🌐 button at the top of {L:Trang chủ} to open {L:Ngôn ngữ & tiền tệ}: 6 languages and 6 currencies. Prices are converted using reference exchange rates.',
            '{L:Trang chủ}上部の🌐ボタンをタップすると{L:Ngôn ngữ & tiền tệ}が開きます（6言語・6通貨）。価格は参考為替レートで換算されます。',
            '{L:Trang chủ} 위쪽의 🌐 버튼을 누르면 {L:Ngôn ngữ & tiền tệ}가 열려요(6개 언어, 6개 통화). 가격은 참고 환율로 환산돼요.',
            '点按{L:Trang chủ}顶部的🌐按钮打开{L:Ngôn ngữ & tiền tệ}：6 种语言、6 种货币。价格按参考汇率换算。',
            'แตะปุ่ม 🌐 ด้านบนของ{L:Trang chủ}เพื่อเปิด{L:Ngôn ngữ & tiền tệ}: 6 ภาษาและ 6 สกุลเงิน ราคาแปลงตามอัตราแลกเปลี่ยนอ้างอิง'],
          ['Trong {L:Cá nhân} có {L:Giao diện} ({L:Sáng}/{L:Tối}/{L:Hệ thống}), {L:Đổi phông chữ}, {L:Đổi cỡ chữ} và {L:Chia sẻ} kèm mã QR.',
            'In {L:Cá nhân} you\'ll find {L:Giao diện} ({L:Sáng}/{L:Tối}/{L:Hệ thống}), {L:Đổi phông chữ}, {L:Đổi cỡ chữ} and {L:Chia sẻ} with a QR code.',
            '{L:Cá nhân}には{L:Giao diện}（{L:Sáng}/{L:Tối}/{L:Hệ thống}）、{L:Đổi phông chữ}、{L:Đổi cỡ chữ}、QRコード付きの{L:Chia sẻ}があります。',
            '{L:Cá nhân}에는 {L:Giao diện}({L:Sáng}/{L:Tối}/{L:Hệ thống}), {L:Đổi phông chữ}, {L:Đổi cỡ chữ}, QR 코드가 있는 {L:Chia sẻ}가 있어요.',
            '{L:Cá nhân}中有{L:Giao diện}（{L:Sáng}/{L:Tối}/{L:Hệ thống}）、{L:Đổi phông chữ}、{L:Đổi cỡ chữ}以及带二维码的{L:Chia sẻ}。',
            'ใน{L:Cá nhân}มี{L:Giao diện} ({L:Sáng}/{L:Tối}/{L:Hệ thống}) {L:Đổi phông chữ} {L:Đổi cỡ chữ} และ{L:Chia sẻ}พร้อมคิวอาร์โค้ด']
        ] },
      { e: '📲', app: true, h: ['Cài đặt ứng dụng', 'Install the app', 'アプリをインストール', '앱 설치', '安装应用', 'ติดตั้งแอป'],
        li: [
          ['Cài Giao Ăn Ngon vào máy như một ứng dụng: có biểu tượng riêng, mở toàn màn hình, không có thanh địa chỉ và dùng được khi không có mạng.',
            'Install Giao Ăn Ngon on your device like an app: its own icon, full screen with no address bar, and it works offline.',
            'Giao Ăn Ngonをアプリのようにインストールできます。専用アイコン付きで、アドレスバーのない全画面表示、オフラインでも使えます。',
            'Giao Ăn Ngon을 앱처럼 설치할 수 있어요. 전용 아이콘, 주소창 없는 전체 화면, 오프라인에서도 사용 가능해요.',
            '可像应用一样安装 Giao Ăn Ngon：拥有专属图标，全屏无地址栏，离线也能使用。',
            'ติดตั้ง Giao Ăn Ngon ลงเครื่องเหมือนแอป มีไอคอนของตัวเอง เปิดเต็มจอไม่มีแถบที่อยู่ และใช้งานได้แม้ออฟไลน์'],
          ['Android (Chrome hoặc Samsung Internet): trang được cài thành ứng dụng thật (WebAPK), có trong danh sách ứng dụng và Cài đặt › Ứng dụng của máy — không phải lối tắt.',
            'Android (Chrome or Samsung Internet): the site is installed as a real app (WebAPK) that appears in your app drawer and in Settings › Apps — not a shortcut.',
            'Android（ChromeまたはSamsung Internet）：本物のアプリ（WebAPK）としてインストールされ、アプリ一覧や「設定 › アプリ」にも表示されます。ショートカットではありません。',
            'Android(Chrome 또는 삼성 인터넷): 실제 앱(WebAPK)으로 설치되어 앱 목록과 설정 › 애플리케이션에 표시돼요. 바로가기가 아니에요.',
            'Android（Chrome 或三星浏览器）：会安装为真正的应用（WebAPK），出现在应用列表和“设置 › 应用”中，而不是快捷方式。',
            'Android (Chrome หรือ Samsung Internet): ติดตั้งเป็นแอปจริง (WebAPK) แสดงในรายการแอปและในการตั้งค่า › แอป ไม่ใช่ทางลัด'],
          ['iPhone/iPad: mở bằng Safari → nút Chia sẻ → Thêm vào MH chính. Máy tính: bấm biểu tượng cài đặt trên thanh địa chỉ của Chrome hoặc Edge.',
            'iPhone/iPad: open in Safari → Share button → Add to Home Screen. Computer: click the install icon in the Chrome or Edge address bar.',
            'iPhone/iPad：Safariで開き、共有ボタン →「ホーム画面に追加」。パソコン：ChromeまたはEdgeのアドレスバーにあるインストールアイコンをクリック。',
            'iPhone/iPad: Safari에서 열고 공유 버튼 → 홈 화면에 추가. 컴퓨터: Chrome 또는 Edge 주소창의 설치 아이콘을 클릭하세요.',
            'iPhone/iPad：用 Safari 打开 → 分享按钮 →“添加到主屏幕”。电脑：点击 Chrome 或 Edge 地址栏中的安装图标。',
            'iPhone/iPad: เปิดด้วย Safari → ปุ่มแชร์ → เพิ่มไปยังหน้าจอโฮม คอมพิวเตอร์: คลิกไอคอนติดตั้งในแถบที่อยู่ของ Chrome หรือ Edge'],
          ['Lỡ xóa ứng dụng? Mở lại trang bằng trình duyệt rồi bấm {L:Cài đặt ứng dụng} lần nữa để cài lại như bình thường. Dữ liệu lưu trong trình duyệt nên thường vẫn còn.',
            'Removed the app by mistake? Open the site in your browser again and tap {L:Cài đặt ứng dụng} to reinstall it as normal. Your data lives in the browser, so it usually stays.',
            '誤ってアプリを削除した場合は、ブラウザでもう一度サイトを開き{L:Cài đặt ứng dụng}をタップすれば通常どおり再インストールできます。データはブラウザに保存されているため、通常は残っています。',
            '실수로 앱을 삭제했나요? 브라우저에서 사이트를 다시 열고 {L:Cài đặt ứng dụng}을 누르면 평소처럼 다시 설치돼요. 데이터는 브라우저에 저장되어 있어 보통 그대로 남아 있어요.',
            '不小心删除了应用？用浏览器重新打开网站，再点按{L:Cài đặt ứng dụng}即可正常重新安装。数据保存在浏览器中，通常仍会保留。',
            'เผลอลบแอป? เปิดเว็บด้วยเบราว์เซอร์อีกครั้งแล้วแตะ{L:Cài đặt ứng dụng}เพื่อติดตั้งใหม่ได้ตามปกติ ข้อมูลเก็บอยู่ในเบราว์เซอร์ จึงมักยังอยู่ครบ']
        ] },
      { e: '📴', h: ['Dùng khi không có mạng', 'Using it offline', 'オフラインで使う', '오프라인 사용', '离线使用', 'ใช้งานแบบออฟไลน์'],
        li: [
          ['Sau lần mở đầu tiên, trang tự lưu lại để mở được cả khi mất mạng. Lượt truy cập, tỷ giá và thông báo sẽ cập nhật khi có mạng trở lại.',
            'After the first visit, the site saves itself so it opens even without a connection. The visit counter, exchange rates and notifications update once you are back online.',
            '初回に開いた後はサイトが端末に保存され、通信がなくても開けます。訪問数・為替レート・通知は、オンラインに戻ると更新されます。',
            '처음 연 뒤에는 사이트가 기기에 저장되어 인터넷이 없어도 열려요. 방문 수, 환율, 알림은 다시 연결되면 업데이트돼요.',
            '首次打开后，网站会自动保存，即使断网也能打开。访问量、汇率和通知会在恢复联网后更新。',
            'หลังเปิดครั้งแรก เว็บจะบันทึกตัวเองไว้ เปิดได้แม้ไม่มีอินเทอร์เน็ต ยอดผู้เข้าชม อัตราแลกเปลี่ยน และการแจ้งเตือนจะอัปเดตเมื่อกลับมาออนไลน์'],
          ['Mọi thứ bạn làm được lưu tự động trên máy này, không cần tài khoản hay đăng nhập.',
            'Everything you do is saved automatically on this device — no account or sign-in needed.',
            '操作内容はすべてこの端末に自動保存されます。アカウント登録やログインは不要です。',
            '모든 활동은 이 기기에 자동 저장돼요. 계정이나 로그인이 필요 없어요.',
            '你的所有操作都会自动保存在本设备上，无需账号或登录。',
            'ทุกอย่างที่คุณทำจะถูกบันทึกอัตโนมัติบนเครื่องนี้ ไม่ต้องมีบัญชีหรือเข้าสู่ระบบ']
        ] },
      { e: '🗑️', h: ['Xóa dữ liệu', 'Deleting your data', 'データの削除', '데이터 삭제', '删除数据', 'การลบข้อมูล'],
        li: [
          ['Vào {L:Cá nhân} → {L:Dữ liệu} → {L:Xóa dữ liệu} để xóa toàn bộ giỏ hàng, đơn hàng và tiến trình trò chơi trên máy này.',
            'Go to {L:Cá nhân} → {L:Dữ liệu} → {L:Xóa dữ liệu} to erase your cart, orders and game progress on this device.',
            '{L:Cá nhân} → {L:Dữ liệu} → {L:Xóa dữ liệu}で、この端末のカート・注文・ゲームの進行状況をすべて削除できます。',
            '{L:Cá nhân} → {L:Dữ liệu} → {L:Xóa dữ liệu}에서 이 기기의 장바구니, 주문, 게임 진행 상황을 모두 지울 수 있어요.',
            '前往{L:Cá nhân} → {L:Dữ liệu} → {L:Xóa dữ liệu}，即可清除本设备上的购物车、订单和游戏进度。',
            'ไปที่{L:Cá nhân} → {L:Dữ liệu} → {L:Xóa dữ liệu} เพื่อลบตะกร้า คำสั่งซื้อ และความคืบหน้าในเกมทั้งหมดบนเครื่องนี้'],
          ['Việc xóa cần xác nhận và không thể hoàn tác.',
            'Deleting requires confirmation and cannot be undone.',
            '削除には確認が必要で、元に戻すことはできません。',
            '삭제하려면 확인이 필요하며 되돌릴 수 없어요.',
            '删除前需要确认，且无法撤销。',
            'การลบต้องยืนยันก่อนและไม่สามารถย้อนกลับได้']
        ] },
      { e: '❓', h: ['Câu hỏi thường gặp', 'Frequently asked questions', 'よくある質問', '자주 묻는 질문', '常见问题', 'คำถามที่พบบ่อย'],
        qa: [
          [['Đồ ăn có được giao thật không?', 'Is the food really delivered?', '本当に料理が届きますか？', '음식이 진짜 배달되나요?', '真的会送餐吗？', 'อาหารจะถูกส่งจริงไหม?'],
            ['Không. Đây là trò chơi giả lập; không có cửa hàng, shipper hay giao hàng thật.',
              'No. This is a simulation game; there are no real restaurants, shippers or deliveries.',
              'いいえ。これはシミュレーションゲームで、実際の店舗・配達員・配達はありません。',
              '아니요. 시뮬레이션 게임이라 실제 가게, 배달원, 배달이 없어요.',
              '不会。这是模拟游戏，没有真实的餐厅、骑手或配送。',
              'ไม่ เป็นเกมจำลอง ไม่มีร้านอาหาร ไรเดอร์ หรือการจัดส่งจริง']],
          [['Tôi có bị trừ tiền không?', 'Will I be charged?', 'お金はかかりますか？', '돈이 결제되나요?', '会扣钱吗？', 'จะถูกเก็บเงินไหม?'],
            ['Không. Trang hoàn toàn miễn phí, không thu và không lưu bất kỳ thông tin thanh toán nào.',
              'No. The site is completely free and never collects or stores any payment information.',
              'いいえ。完全無料で、支払い情報を収集・保存することは一切ありません。',
              '아니요. 완전히 무료이며 결제 정보를 수집하거나 저장하지 않아요.',
              '不会。网站完全免费，不收集也不保存任何付款信息。',
              'ไม่ เว็บนี้ฟรีทั้งหมด และไม่เก็บหรือบันทึกข้อมูลการชำระเงินใด ๆ']],
          [['Đổi điện thoại thì dữ liệu có theo không?', 'Does my data move to a new phone?', '機種変更するとデータは引き継がれますか？', '휴대폰을 바꾸면 데이터가 옮겨지나요?', '换手机后数据会跟着走吗？', 'เปลี่ยนโทรศัพท์แล้วข้อมูลจะตามไปไหม?'],
            ['Không. Dữ liệu chỉ nằm trên máy và trình duyệt bạn đang dùng.',
              'No. Your data stays only on the device and browser you are using.',
              'いいえ。データは今お使いの端末とブラウザにのみ保存されます。',
              '아니요. 데이터는 지금 사용 중인 기기와 브라우저에만 있어요.',
              '不会。数据只保存在你当前使用的设备和浏览器中。',
              'ไม่ ข้อมูลอยู่บนเครื่องและเบราว์เซอร์ที่คุณใช้อยู่เท่านั้น']],
          [['Vì sao tôi chưa thấy nút cài đặt trực tiếp?', 'Why don\'t I see a one-tap install?', 'ワンタップでインストールできないのはなぜ？', '바로 설치가 안 되는 이유는?', '为什么无法一键安装？', 'ทำไมติดตั้งในคลิกเดียวไม่ได้?'],
            ['Một số trình duyệt (Safari, Firefox, trình duyệt bên trong Zalo/Facebook) không hỗ trợ cài trực tiếp. Bấm {L:Cài đặt ứng dụng} để xem hướng dẫn cho đúng trình duyệt của bạn.',
              'Some browsers (Safari, Firefox, the in-app browsers of Zalo/Facebook) don\'t support one-tap install. Tap {L:Cài đặt ứng dụng} to see the steps for your browser.',
              '一部のブラウザ（Safari、Firefox、Zalo/Facebookのアプリ内ブラウザ）はワンタップでのインストールに対応していません。{L:Cài đặt ứng dụng}をタップすると、お使いのブラウザ向けの手順が表示されます。',
              '일부 브라우저(Safari, Firefox, Zalo/Facebook 인앱 브라우저)는 바로 설치를 지원하지 않아요. {L:Cài đặt ứng dụng}을 누르면 사용 중인 브라우저에 맞는 방법이 나와요.',
              '部分浏览器（Safari、Firefox、Zalo/Facebook 内置浏览器）不支持一键安装。点按{L:Cài đặt ứng dụng}即可查看适合你浏览器的步骤。',
              'บางเบราว์เซอร์ (Safari, Firefox, เบราว์เซอร์ในแอป Zalo/Facebook) ไม่รองรับการติดตั้งในคลิกเดียว แตะ{L:Cài đặt ứng dụng}เพื่อดูวิธีสำหรับเบราว์เซอร์ของคุณ']]
        ] }
    ]
  },

  privacy: {
    e: '🔒',
    h: ['Chính sách quyền riêng tư', 'Privacy policy', 'プライバシーポリシー', '개인정보 처리방침', '隐私政策', 'นโยบายความเป็นส่วนตัว'],
    sub: ['Trang lưu gì và gửi gì', 'What the site stores and sends', '保存・送信する情報', '저장하고 보내는 정보', '网站保存和发送的内容', 'เว็บเก็บและส่งอะไรบ้าง'],
    d: ['Giao Ăn Ngon được làm để chơi cho vui và tôn trọng quyền riêng tư của bạn: không cần tài khoản, không quảng cáo, không theo dõi. Chính sách này nói rõ trang lưu gì, gửi gì và bạn kiểm soát dữ liệu ra sao.',
      'Giao Ăn Ngon is made for fun and respects your privacy: no account, no ads, no tracking. This policy explains what the site stores, what it sends and how you stay in control of your data.',
      'Giao Ăn Ngonは楽しむためのサイトで、あなたのプライバシーを尊重します。アカウント不要・広告なし・トラッキングなし。このポリシーでは、何を保存し何を送信するのか、データをどう管理できるのかを説明します。',
      'Giao Ăn Ngon은 재미로 즐기기 위해 만들어졌으며 여러분의 개인정보를 존중해요. 계정, 광고, 추적이 없어요. 이 방침은 사이트가 무엇을 저장하고 보내는지, 데이터를 어떻게 관리할 수 있는지 설명해요.',
      'Giao Ăn Ngon 只为娱乐而做，并尊重你的隐私：无需账号、没有广告、没有跟踪。本政策说明网站保存什么、发送什么，以及你如何掌控自己的数据。',
      'Giao Ăn Ngon สร้างขึ้นเพื่อความสนุกและเคารพความเป็นส่วนตัวของคุณ ไม่ต้องมีบัญชี ไม่มีโฆษณา ไม่มีการติดตาม นโยบายนี้อธิบายว่าเว็บเก็บอะไร ส่งอะไร และคุณควบคุมข้อมูลได้อย่างไร'],
    s: [
      { e: '✨', h: ['Tóm tắt', 'Summary', '概要', '요약', '摘要', 'สรุป'],
        li: [
          ['Không cần đăng ký hay đăng nhập. Trang không hỏi tên, số điện thoại, email hay địa chỉ thật của bạn.',
            'No sign-up or sign-in. The site never asks for your name, phone number, email or real address.',
            '会員登録もログインも不要です。氏名・電話番号・メールアドレス・実際の住所を尋ねることはありません。',
            '회원가입이나 로그인이 필요 없어요. 이름, 전화번호, 이메일, 실제 주소를 묻지 않아요.',
            '无需注册或登录。网站不会询问你的姓名、电话、邮箱或真实地址。',
            'ไม่ต้องสมัครหรือเข้าสู่ระบบ เว็บไม่ถามชื่อ เบอร์โทร อีเมล หรือที่อยู่จริงของคุณ'],
          ['Không quảng cáo, không công cụ phân tích, không cookie theo dõi, không bán hay chia sẻ dữ liệu cho bất kỳ ai.',
            'No ads, no analytics tools, no tracking cookies, and your data is never sold or shared with anyone.',
            '広告・解析ツール・トラッキングCookieは使用せず、データを販売したり第三者と共有したりすることもありません。',
            '광고, 분석 도구, 추적 쿠키가 없고 데이터를 판매하거나 누구와도 공유하지 않아요.',
            '没有广告、没有分析工具、没有跟踪 Cookie，也绝不出售或与任何人分享你的数据。',
            'ไม่มีโฆษณา ไม่มีเครื่องมือวิเคราะห์ ไม่มีคุกกี้ติดตาม และไม่ขายหรือแบ่งปันข้อมูลให้ใคร'],
          ['Gần như mọi dữ liệu chỉ nằm trên máy của bạn.',
            'Almost all data stays on your own device.',
            'ほぼすべてのデータはお使いの端末内だけに保存されます。',
            '거의 모든 데이터는 여러분의 기기에만 있어요.',
            '几乎所有数据都只保存在你自己的设备上。',
            'ข้อมูลเกือบทั้งหมดอยู่บนเครื่องของคุณเท่านั้น']
        ] },
      { e: '📱', h: ['Dữ liệu lưu trên máy của bạn', 'Data stored on your device', '端末に保存されるデータ', '기기에 저장되는 데이터', '保存在你设备上的数据', 'ข้อมูลที่เก็บบนเครื่องของคุณ'],
        li: [
          ['Trang dùng bộ nhớ của trình duyệt để lưu: giỏ hàng, đơn hàng ảo, đơn nháp, món đã xem, cài đặt (ngôn ngữ, tiền tệ, giao diện, phông chữ, quốc gia đang chọn) và tiến trình trò chơi (Shipper, quốc kỳ, XP, Xu, chuỗi ngày, nhiệm vụ).',
            'The site uses your browser\'s storage to keep: your cart, virtual orders, drafts, recently viewed dishes, settings (language, currency, appearance, font, selected country) and game progress (Shippers, flags, XP, Coins, streaks, missions).',
            'サイトはブラウザのストレージに次の情報を保存します：カート、仮想の注文、下書き、閲覧した料理、設定（言語・通貨・表示・フォント・選択中の国）、ゲームの進行状況（Shipper・国旗・XP・コイン・連続記録・ミッション）。',
            '사이트는 브라우저 저장소에 다음을 저장해요: 장바구니, 가상 주문, 임시 저장 주문, 최근 본 메뉴, 설정(언어, 통화, 화면, 글꼴, 선택한 국가), 게임 진행 상황(Shipper, 국기, XP, 코인, 연속 기록, 미션).',
            '网站使用浏览器存储保存：购物车、虚拟订单、草稿、浏览过的菜品、设置（语言、货币、外观、字体、所选国家）以及游戏进度（Shipper、国旗、XP、金币、连续记录、任务）。',
            'เว็บใช้พื้นที่จัดเก็บของเบราว์เซอร์เพื่อเก็บ: ตะกร้า คำสั่งซื้อจำลอง ฉบับร่าง เมนูที่ดูล่าสุด การตั้งค่า (ภาษา สกุลเงิน หน้าตา ฟอนต์ ประเทศที่เลือก) และความคืบหน้าในเกม (Shipper ธงชาติ XP เหรียญ สถิติต่อเนื่อง ภารกิจ)'],
          ['Trang cũng lưu một bản sao của chính nó (bộ nhớ đệm) để mở được khi không có mạng.',
            'It also keeps a copy of itself (cache) so it can open offline.',
            'オフラインでも開けるように、サイト自体のコピー（キャッシュ）も保存します。',
            '오프라인에서도 열 수 있도록 사이트 자체의 사본(캐시)도 저장해요.',
            '网站还会保存自身的副本（缓存），以便离线打开。',
            'เว็บยังเก็บสำเนาของตัวเอง (แคช) ไว้เพื่อเปิดได้แม้ออฟไลน์'],
          ['Những dữ liệu này không được gửi lên máy chủ nào và người làm trang không xem được.',
            'This data is not uploaded to any server, and the site\'s creator cannot see it.',
            'これらのデータはどのサーバーにも送信されず、サイトの作成者も見ることはできません。',
            '이 데이터는 어떤 서버에도 전송되지 않으며 사이트 제작자도 볼 수 없어요.',
            '这些数据不会上传到任何服务器，网站作者也无法查看。',
            'ข้อมูลเหล่านี้ไม่ถูกส่งไปยังเซิร์ฟเวอร์ใด และผู้สร้างเว็บก็มองไม่เห็น'],
          ['Địa chỉ giao hàng {L:Nhà mình} và các phương thức thanh toán đều là giả lập; không có thông tin thanh toán thật nào được nhập hay lưu.',
            'The delivery address {L:Nhà mình} and all payment methods are simulated; no real payment details are ever entered or stored.',
            '配達先の{L:Nhà mình}や支払い方法はすべてシミュレーションで、実際の支払い情報が入力・保存されることはありません。',
            '배달 주소 {L:Nhà mình}와 모든 결제 수단은 가상이에요. 실제 결제 정보는 입력되거나 저장되지 않아요.',
            '收货地址{L:Nhà mình}和所有付款方式都是模拟的，不会输入或保存任何真实付款信息。',
            'ที่อยู่จัดส่ง{L:Nhà mình}และวิธีชำระเงินทั้งหมดเป็นการจำลอง ไม่มีการกรอกหรือเก็บข้อมูลการชำระเงินจริง']
        ] },
      { e: '👀', h: ['Bộ đếm lượt truy cập', 'Visit counter', '訪問数カウンター', '방문자 수', '访问量统计', 'ตัวนับผู้เข้าชม'],
        li: [
          ['Ở lần mở đầu tiên, trang gửi tới máy chủ Google Apps Script một mã ngẫu nhiên do trình duyệt tự tạo. Mã này không gắn với tên, tài khoản hay danh tính của bạn.',
            'On your first visit, the site sends a random code generated by your browser to a Google Apps Script server. This code is not linked to your name, account or identity.',
            '初回訪問時、ブラウザが生成したランダムなコードをGoogle Apps Scriptのサーバーに送信します。このコードは氏名・アカウント・個人を特定する情報とは結びついていません。',
            '처음 방문할 때 브라우저가 만든 무작위 코드를 Google Apps Script 서버로 보내요. 이 코드는 이름, 계정, 신원과 연결되지 않아요.',
            '首次访问时，网站会把浏览器生成的随机代码发送到 Google Apps Script 服务器。该代码与你的姓名、账号或身份无关。',
            'ในการเข้าชมครั้งแรก เว็บจะส่งรหัสสุ่มที่เบราว์เซอร์สร้างขึ้นไปยังเซิร์ฟเวอร์ Google Apps Script รหัสนี้ไม่ผูกกับชื่อ บัญชี หรือตัวตนของคุณ'],
          ['Máy chủ chỉ giữ mã này tạm thời (tối đa khoảng 6 giờ) để tránh đếm trùng và chỉ lưu một con số tổng vào Google Sheets — không lưu danh sách người truy cập.',
            'The server keeps the code only temporarily (up to about 6 hours) to avoid double counting, and stores just one total number in Google Sheets — no list of visitors.',
            'サーバーは重複カウントを防ぐためにこのコードを一時的（最長約6時間）にのみ保持し、Google スプレッドシートには合計数だけを保存します。訪問者のリストは保存しません。',
            '서버는 중복 집계를 막기 위해 이 코드를 잠시(최대 약 6시간)만 보관하고, Google Sheets에는 총합 숫자 하나만 저장해요. 방문자 목록은 저장하지 않아요.',
            '服务器仅临时保留该代码（最长约 6 小时）以避免重复计数，并只在 Google 表格中保存一个总数，不保存访问者名单。',
            'เซิร์ฟเวอร์เก็บรหัสนี้ไว้ชั่วคราวเท่านั้น (สูงสุดประมาณ 6 ชั่วโมง) เพื่อป้องกันการนับซ้ำ และบันทึกเพียงตัวเลขรวมหนึ่งตัวใน Google Sheets ไม่เก็บรายชื่อผู้เข้าชม'],
          ['Những lần sau, trang chỉ hỏi con số tổng để hiển thị.',
            'After that, the site only asks for the total number to display it.',
            '2回目以降は、表示用に合計数を取得するだけです。',
            '그 이후에는 표시할 총합 숫자만 받아 와요.',
            '此后，网站只会获取总数用于显示。',
            'ครั้งต่อ ๆ ไป เว็บจะขอเพียงตัวเลขรวมเพื่อแสดงผล']
        ] },
      { e: '🔔', h: ['Thông báo giao hàng', 'Delivery notifications', '配達通知', '배달 알림', '送达通知', 'การแจ้งเตือนการจัดส่ง'],
        li: [
          ['Chỉ khi bạn cho phép thông báo, trình duyệt mới tạo một địa chỉ nhận thông báo do dịch vụ thông báo của trình duyệt cấp (ví dụ Google, Mozilla, Apple).',
            'Only if you allow notifications does your browser create a push address, issued by your browser\'s push service (for example Google, Mozilla or Apple).',
            '通知を許可した場合にのみ、ブラウザの通知サービス（Google、Mozilla、Appleなど）が発行する通知用アドレスが作成されます。',
            '알림을 허용한 경우에만 브라우저의 푸시 서비스(예: Google, Mozilla, Apple)가 발급하는 알림 주소가 만들어져요.',
            '只有在你允许通知时，浏览器才会创建一个由其推送服务（如 Google、Mozilla、Apple）分配的推送地址。',
            'เฉพาะเมื่อคุณอนุญาตการแจ้งเตือน เบราว์เซอร์จึงจะสร้างที่อยู่รับการแจ้งเตือนซึ่งออกโดยบริการพุชของเบราว์เซอร์ (เช่น Google, Mozilla, Apple)'],
          ['Khi bạn đặt đơn, trang gửi tới Google Apps Script: mã đơn ảo, thời điểm cần báo và địa chỉ nhận thông báo đó.',
            'When you place an order, the site sends to Google Apps Script: the virtual order code, when to notify you, and that push address.',
            '注文時に、仮想の注文番号・通知するタイミング・その通知用アドレスをGoogle Apps Scriptに送信します。',
            '주문하면 가상 주문 번호, 알림 보낼 시각, 그 알림 주소를 Google Apps Script로 보내요.',
            '下单时，网站会向 Google Apps Script 发送：虚拟订单号、通知时间以及该推送地址。',
            'เมื่อคุณสั่งซื้อ เว็บจะส่งรหัสคำสั่งซื้อจำลอง เวลาที่ต้องแจ้ง และที่อยู่รับการแจ้งเตือนนั้นไปยัง Google Apps Script'],
          ['Thông tin này chỉ dùng để gửi đúng một thông báo {L:Giao hàng thành công}; nó bị xóa ngay khi gửi và tự xóa sau tối đa 24 giờ.',
            'This is used only to send a single {L:Giao hàng thành công} notification; it is deleted as soon as it is sent, and automatically within 24 hours at most.',
            'この情報は{L:Giao hàng thành công}の通知を1回送るためだけに使われ、送信後すぐに、遅くとも24時間以内に自動で削除されます。',
            '이 정보는 {L:Giao hàng thành công} 알림을 한 번 보내는 데만 쓰이며, 보내는 즉시 삭제되고 늦어도 24시간 안에 자동 삭제돼요.',
            '这些信息仅用于发送一条{L:Giao hàng thành công}通知，发送后立即删除，最迟 24 小时内自动删除。',
            'ข้อมูลนี้ใช้เพื่อส่งการแจ้งเตือน{L:Giao hàng thành công}เพียงครั้งเดียว และจะถูกลบทันทีที่ส่ง หรืออัตโนมัติภายใน 24 ชั่วโมง'],
          ['Nội dung thông báo được tạo ngay trên máy bạn; máy chủ chỉ gửi một tín hiệu trống, không chứa dữ liệu cá nhân.',
            'The notification text is created on your own device; the server only sends an empty signal that contains no personal data.',
            '通知の文面はお使いの端末上で作成されます。サーバーが送るのは個人データを含まない空の合図だけです。',
            '알림 내용은 여러분의 기기에서 만들어지고, 서버는 개인 데이터가 없는 빈 신호만 보내요.',
            '通知内容在你的设备上生成，服务器只发送一个不含个人数据的空信号。',
            'ข้อความแจ้งเตือนสร้างขึ้นบนเครื่องของคุณ เซิร์ฟเวอร์ส่งเพียงสัญญาณว่างที่ไม่มีข้อมูลส่วนตัว'],
          ['Bạn có thể tắt thông báo bất cứ lúc nào bằng cách đổi quyền Thông báo của trang trong cài đặt trình duyệt.',
            'You can turn notifications off at any time by changing this site\'s notification permission in your browser settings.',
            '通知は、ブラウザの設定でこのサイトの通知の許可を変更すれば、いつでもオフにできます。',
            '브라우저 설정에서 이 사이트의 알림 권한을 바꾸면 언제든 알림을 끌 수 있어요.',
            '你可以随时在浏览器设置中更改本网站的通知权限来关闭通知。',
            'คุณปิดการแจ้งเตือนได้ทุกเมื่อโดยเปลี่ยนสิทธิ์การแจ้งเตือนของเว็บนี้ในการตั้งค่าเบราว์เซอร์']
        ] },
      { e: '🌐', h: ['Dịch vụ bên thứ ba', 'Third-party services', '外部サービス', '외부 서비스', '第三方服务', 'บริการของบุคคลที่สาม'],
        p: ['Trang tải nội dung từ các dịch vụ dưới đây. Như mọi trang web, các dịch vụ này có thể thấy địa chỉ IP và thông tin trình duyệt của bạn theo chính sách riêng của họ.',
          'The site loads content from the services below. As with any website, these services may see your IP address and browser information under their own privacy policies.',
          'サイトは以下のサービスからコンテンツを読み込みます。一般的なウェブサイトと同様に、これらのサービスは各社のポリシーに従ってIPアドレスやブラウザ情報を取得する場合があります。',
          '사이트는 아래 서비스에서 콘텐츠를 불러와요. 다른 웹사이트와 마찬가지로 이 서비스들은 각자의 방침에 따라 IP 주소와 브라우저 정보를 볼 수 있어요.',
          '网站会从以下服务加载内容。与所有网站一样，这些服务可能会依据其各自的政策获取你的 IP 地址和浏览器信息。',
          'เว็บโหลดเนื้อหาจากบริการด้านล่าง เช่นเดียวกับเว็บไซต์ทั่วไป บริการเหล่านี้อาจเห็นที่อยู่ IP และข้อมูลเบราว์เซอร์ของคุณตามนโยบายของตน'],
        li: [
          ['GitHub Pages — lưu trữ trang web.', 'GitHub Pages — hosts the website.', 'GitHub Pages — ウェブサイトのホスティング。', 'GitHub Pages — 웹사이트 호스팅.', 'GitHub Pages — 托管网站。', 'GitHub Pages — โฮสต์เว็บไซต์'],
          ['Google Apps Script và Google Sheets — đếm lượt truy cập và gửi thông báo giao hàng.', 'Google Apps Script and Google Sheets — visit counter and delivery notifications.', 'Google Apps Script・Google スプレッドシート — 訪問数のカウントと配達通知。', 'Google Apps Script 및 Google Sheets — 방문자 수 집계와 배달 알림.', 'Google Apps Script 和 Google 表格 — 访问量统计和送达通知。', 'Google Apps Script และ Google Sheets — นับผู้เข้าชมและส่งการแจ้งเตือนการจัดส่ง'],
          ['ImgBB (i.ibb.co) — hình ảnh món ăn.', 'ImgBB (i.ibb.co) — dish photos.', 'ImgBB（i.ibb.co）— 料理の画像。', 'ImgBB (i.ibb.co) — 메뉴 사진.', 'ImgBB（i.ibb.co）— 菜品图片。', 'ImgBB (i.ibb.co) — รูปภาพอาหาร'],
          ['ExchangeRate-API (open.er-api.com) — tỷ giá tham khảo khi đổi tiền tệ.', 'ExchangeRate-API (open.er-api.com) — reference exchange rates for currency conversion.', 'ExchangeRate-API（open.er-api.com）— 通貨換算用の参考為替レート。', 'ExchangeRate-API (open.er-api.com) — 통화 환산용 참고 환율.', 'ExchangeRate-API（open.er-api.com）— 货币换算用的参考汇率。', 'ExchangeRate-API (open.er-api.com) — อัตราแลกเปลี่ยนอ้างอิงสำหรับการแปลงสกุลเงิน'],
          ['Google Fonts — chỉ khi bạn chọn một phông chữ khác phông mặc định của máy.', 'Google Fonts — only when you choose a font other than your device\'s default.', 'Google Fonts — 端末標準以外のフォントを選んだ場合のみ。', 'Google Fonts — 기기 기본 글꼴이 아닌 글꼴을 선택한 경우에만.', 'Google Fonts — 仅在你选择设备默认字体以外的字体时。', 'Google Fonts — เฉพาะเมื่อคุณเลือกฟอนต์อื่นที่ไม่ใช่ฟอนต์เริ่มต้นของเครื่อง'],
          ['Dịch vụ thông báo của trình duyệt (như Google, Mozilla, Apple) — chuyển thông báo tới máy bạn nếu bạn cho phép thông báo.', 'Your browser\'s push service (such as Google, Mozilla or Apple) — delivers notifications to your device if you allow them.', 'ブラウザの通知サービス（Google、Mozilla、Appleなど）— 通知を許可した場合に端末へ通知を届けます。', '브라우저의 푸시 서비스(Google, Mozilla, Apple 등) — 알림을 허용한 경우 기기로 알림을 전달해요.', '浏览器的推送服务（如 Google、Mozilla、Apple）— 在你允许通知后将通知送达设备。', 'บริการพุชของเบราว์เซอร์ (เช่น Google, Mozilla, Apple) — ส่งการแจ้งเตือนมายังเครื่องของคุณหากคุณอนุญาต']
        ] },
      { e: '🛡️', h: ['Quyền kiểm soát của bạn', 'Your choices and controls', 'あなたが管理できること', '여러분이 할 수 있는 것', '你的选择与控制', 'สิทธิ์และการควบคุมของคุณ'],
        li: [
          ['Xem và xóa: mọi dữ liệu đều hiển thị ngay trong trang; vào {L:Cá nhân} → {L:Xóa dữ liệu} để xóa toàn bộ trên máy này.',
            'View and delete: all your data is visible right in the app; go to {L:Cá nhân} → {L:Xóa dữ liệu} to erase everything on this device.',
            '確認と削除：データはすべてアプリ内で確認できます。{L:Cá nhân} → {L:Xóa dữ liệu}で、この端末のデータをすべて削除できます。',
            '확인과 삭제: 모든 데이터는 앱 안에서 바로 볼 수 있고, {L:Cá nhân} → {L:Xóa dữ liệu}에서 이 기기의 데이터를 모두 지울 수 있어요.',
            '查看与删除：所有数据都能在应用内直接看到；前往{L:Cá nhân} → {L:Xóa dữ liệu}即可清除本设备上的全部数据。',
            'ดูและลบ: ข้อมูลทั้งหมดแสดงอยู่ในแอป ไปที่{L:Cá nhân} → {L:Xóa dữ liệu}เพื่อลบทุกอย่างบนเครื่องนี้'],
          ['Bạn cũng có thể xóa dữ liệu trang web trong cài đặt trình duyệt, hoặc gỡ ứng dụng đã cài.',
            'You can also clear this site\'s data in your browser settings, or uninstall the installed app.',
            'ブラウザの設定からサイトデータを消去したり、インストールしたアプリを削除したりすることもできます。',
            '브라우저 설정에서 사이트 데이터를 지우거나 설치한 앱을 삭제할 수도 있어요.',
            '你也可以在浏览器设置中清除本网站数据，或卸载已安装的应用。',
            'คุณยังล้างข้อมูลของเว็บนี้ในการตั้งค่าเบราว์เซอร์ หรือถอนการติดตั้งแอปได้'],
          ['Tắt quyền thông báo thì trang ngừng gửi địa chỉ nhận thông báo khi đặt đơn.',
            'If notification permission is off, the site stops sending a push address when you order.',
            '通知の許可をオフにすると、注文時に通知用アドレスは送信されません。',
            '알림 권한을 끄면 주문할 때 알림 주소를 보내지 않아요.',
            '关闭通知权限后，下单时网站不会发送推送地址。',
            'หากปิดสิทธิ์การแจ้งเตือน เว็บจะไม่ส่งที่อยู่รับการแจ้งเตือนเมื่อสั่งซื้อ'],
          ['Dùng chế độ ẩn danh nếu không muốn lưu lại gì sau khi đóng trình duyệt.',
            'Use private/incognito mode if you don\'t want anything kept after closing the browser.',
            'ブラウザを閉じた後に何も残したくない場合は、シークレットモードをご利用ください。',
            '브라우저를 닫은 뒤 아무것도 남기고 싶지 않다면 시크릿 모드를 사용하세요.',
            '如果不想在关闭浏览器后留下任何内容，请使用无痕模式。',
            'ใช้โหมดไม่ระบุตัวตนหากไม่ต้องการให้เก็บอะไรไว้หลังปิดเบราว์เซอร์']
        ] },
      { e: '🔐', h: ['Bảo mật', 'Security', 'セキュリティ', '보안', '安全', 'ความปลอดภัย'],
        li: [
          ['Trang chạy hoàn toàn qua kết nối mã hóa HTTPS.',
            'The site runs entirely over encrypted HTTPS connections.',
            'サイトはすべて暗号化されたHTTPS接続で動作します。',
            '사이트는 모두 암호화된 HTTPS 연결로 동작해요.',
            '网站全程使用加密的 HTTPS 连接。',
            'เว็บทำงานผ่านการเชื่อมต่อ HTTPS ที่เข้ารหัสทั้งหมด'],
          ['Vì dữ liệu nằm trên máy bạn, ai dùng máy của bạn cũng có thể xem được — hãy khóa màn hình để giữ an toàn.',
            'Because your data lives on your device, anyone using it can see it — keep your screen locked to stay safe.',
            'データは端末内にあるため、端末を使う人は誰でも見ることができます。画面ロックで安全を保ちましょう。',
            '데이터가 기기에 있기 때문에 기기를 쓰는 사람은 누구나 볼 수 있어요. 화면 잠금으로 안전하게 지키세요.',
            '由于数据保存在你的设备上，任何使用该设备的人都能看到，请锁屏以保障安全。',
            'เนื่องจากข้อมูลอยู่บนเครื่องของคุณ ใครที่ใช้เครื่องก็เห็นได้ ควรล็อกหน้าจอเพื่อความปลอดภัย']
        ] },
      { e: '🧒', h: ['Trẻ em', 'Children', 'お子さま', '어린이', '儿童', 'เด็ก'],
        li: [
          ['Trang phù hợp với mọi lứa tuổi và không thu thập thông tin cá nhân của bất kỳ ai, kể cả trẻ em.',
            'The site is suitable for all ages and does not collect personal information from anyone, including children.',
            'サイトは全年齢向けで、お子さまを含め誰の個人情報も収集しません。',
            '사이트는 모든 연령에 적합하며 어린이를 포함해 누구의 개인정보도 수집하지 않아요.',
            '网站适合所有年龄段，不收集任何人（包括儿童）的个人信息。',
            'เว็บเหมาะกับทุกวัยและไม่เก็บข้อมูลส่วนบุคคลของใคร รวมถึงเด็ก']
        ] },
      { e: '📝', h: ['Thay đổi chính sách', 'Changes to this policy', 'ポリシーの変更', '방침 변경', '政策变更', 'การเปลี่ยนแปลงนโยบาย'],
        li: [
          ['Chính sách có thể được cập nhật khi trang có tính năng mới; ngày cập nhật được ghi ở đầu trang.',
            'This policy may be updated when new features are added; the update date is shown at the top of this page.',
            '新機能の追加に伴い本ポリシーを更新する場合があります。更新日はこのページの上部に記載します。',
            '새 기능이 추가되면 이 방침이 업데이트될 수 있으며, 업데이트 날짜는 페이지 상단에 표시돼요.',
            '网站新增功能时，本政策可能会更新，更新日期显示在页面顶部。',
            'นโยบายนี้อาจปรับปรุงเมื่อมีฟีเจอร์ใหม่ วันที่ปรับปรุงจะแสดงอยู่ด้านบนของหน้านี้'],
          ['Tiếp tục sử dụng sau khi cập nhật nghĩa là bạn đồng ý với bản mới.',
            'Continuing to use the site after an update means you accept the new version.',
            '更新後も引き続き利用された場合、新しい内容に同意したものとみなします。',
            '업데이트 후에도 계속 이용하면 새 방침에 동의한 것으로 봐요.',
            '更新后继续使用即表示你同意新版本。',
            'การใช้งานต่อหลังการปรับปรุงถือว่าคุณยอมรับฉบับใหม่']
        ] },
      { e: '💬', h: ['Liên hệ', 'Contact', 'お問い合わせ', '문의', '联系我们', 'ติดต่อ'],
        li: [
          ['Nếu có câu hỏi về quyền riêng tư, hãy liên hệ người làm trang qua GitHub: {G}.',
            'If you have questions about privacy, contact the site\'s creator on GitHub: {G}.',
            'プライバシーに関するご質問は、GitHubでサイト作成者にお問い合わせください：{G}',
            '개인정보 관련 문의는 GitHub에서 사이트 제작자에게 연락해 주세요: {G}',
            '如对隐私有任何疑问，请通过 GitHub 联系网站作者：{G}',
            'หากมีคำถามเรื่องความเป็นส่วนตัว ติดต่อผู้สร้างเว็บได้ทาง GitHub: {G}']
        ] }
    ]
  },

  terms: {
    e: '📜',
    h: ['Điều khoản sử dụng', 'Terms of use', '利用規約', '이용약관', '使用条款', 'ข้อกำหนดการใช้งาน'],
    sub: ['Quy định khi sử dụng', 'Rules for using the site', 'ご利用のルール', '이용 규칙', '使用规则', 'กฎการใช้งาน'],
    d: ['Vui lòng đọc kỹ trước khi sử dụng. Khi dùng Giao Ăn Ngon (trang web hoặc ứng dụng đã cài), bạn đồng ý với các điều khoản dưới đây.',
      'Please read carefully before using. By using Giao Ăn Ngon (the website or the installed app), you agree to the terms below.',
      'ご利用前によくお読みください。Giao Ăn Ngon（ウェブサイトまたはインストールしたアプリ）を利用することで、以下の規約に同意したものとみなします。',
      '이용하기 전에 꼼꼼히 읽어 주세요. Giao Ăn Ngon(웹사이트 또는 설치한 앱)을 이용하면 아래 약관에 동의하는 것으로 봐요.',
      '使用前请仔细阅读。使用 Giao Ăn Ngon（网站或已安装的应用）即表示你同意以下条款。',
      'โปรดอ่านอย่างละเอียดก่อนใช้งาน การใช้ Giao Ăn Ngon (เว็บไซต์หรือแอปที่ติดตั้ง) ถือว่าคุณยอมรับข้อกำหนดด้านล่าง'],
    s: [
      { e: '🎮', h: ['Giới thiệu dịch vụ', 'About the service', 'サービスについて', '서비스 소개', '服务介绍', 'เกี่ยวกับบริการ'],
        li: [
          ['Giao Ăn Ngon là trang giải trí miễn phí, mô phỏng việc đặt đồ ăn trực tuyến.',
            'Giao Ăn Ngon is a free entertainment site that simulates ordering food online.',
            'Giao Ăn Ngonは、オンラインでの料理注文を再現する無料のエンターテインメントサイトです。',
            'Giao Ăn Ngon은 온라인 음식 주문을 흉내 낸 무료 엔터테인먼트 사이트예요.',
            'Giao Ăn Ngon 是一个模拟在线点餐的免费娱乐网站。',
            'Giao Ăn Ngon เป็นเว็บบันเทิงฟรีที่จำลองการสั่งอาหารออนไลน์'],
          ['Mọi cửa hàng, shipper, đơn hàng, bản đồ và trạng thái giao hàng đều là giả lập.',
            'All restaurants, shippers, orders, maps and delivery statuses are simulated.',
            '店舗・配達員・注文・地図・配達状況はすべてシミュレーションです。',
            '모든 가게, 배달원, 주문, 지도, 배달 상태는 가상이에요.',
            '所有餐厅、骑手、订单、地图和配送状态都是模拟的。',
            'ร้านอาหาร ไรเดอร์ คำสั่งซื้อ แผนที่ และสถานะการจัดส่งทั้งหมดเป็นการจำลอง']
        ] },
      { e: '🚫', h: ['Không giao hàng, không thanh toán thật', 'No real delivery or payment', '実際の配達・支払いはありません', '실제 배달·결제 없음', '无真实配送与付款', 'ไม่มีการจัดส่งหรือชำระเงินจริง'],
        li: [
          ['Không có món ăn nào được nấu hay giao tới bạn.', 'No food is cooked or delivered to you.', '料理が調理されたり届けられたりすることはありません。', '어떤 음식도 조리되거나 배달되지 않아요.', '不会有任何餐食被制作或送到你手中。', 'ไม่มีอาหารใดถูกปรุงหรือส่งถึงคุณ'],
          ['Không có giao dịch tiền thật; các phương thức thanh toán chỉ để mô phỏng và không bao giờ trừ tiền.',
            'There are no real money transactions; payment methods are for simulation only and never charge you.',
            '実際の金銭取引はなく、支払い方法はシミュレーション用で、請求されることはありません。',
            '실제 금전 거래는 없으며 결제 수단은 흉내일 뿐 절대 돈이 빠져나가지 않아요.',
            '没有任何真实资金交易；付款方式仅用于模拟，绝不会扣费。',
            'ไม่มีธุรกรรมเงินจริง วิธีชำระเงินมีไว้จำลองเท่านั้นและไม่มีการตัดเงิน'],
          ['Giá món chỉ để tham khảo; giá quy đổi ngoại tệ dùng tỷ giá tham khảo và có thể khác thực tế.',
            'Prices are for reference only; converted prices use reference exchange rates and may differ from real rates.',
            '価格は参考用です。外貨換算は参考為替レートを使っており、実際とは異なる場合があります。',
            '가격은 참고용이며 환산 가격은 참고 환율을 사용해 실제와 다를 수 있어요.',
            '价格仅供参考；外币换算使用参考汇率，可能与实际不同。',
            'ราคามีไว้อ้างอิงเท่านั้น ราคาที่แปลงสกุลเงินใช้อัตราอ้างอิงและอาจต่างจากจริง']
        ] },
      { e: '🪙', h: ['Xu, XP và phần thưởng', 'Coins, XP and rewards', 'コイン・XP・報酬', '코인, XP, 보상', '金币、XP 与奖励', 'เหรียญ XP และรางวัล'],
        li: [
          ['Xu, XP, cấp độ, Shipper, quốc kỳ và mọi phần thưởng chỉ có giá trị trong trò chơi.',
            'Coins, XP, levels, Shippers, flags and all rewards only have value inside the game.',
            'コイン・XP・レベル・Shipper・国旗などの報酬は、ゲーム内でのみ価値があります。',
            '코인, XP, 레벨, Shipper, 국기 등 모든 보상은 게임 안에서만 가치가 있어요.',
            '金币、XP、等级、Shipper、国旗及所有奖励仅在游戏内有效。',
            'เหรียญ XP เลเวล Shipper ธงชาติ และรางวัลทั้งหมดมีค่าเฉพาะในเกม'],
          ['Chúng không có giá trị tiền tệ, không thể mua bán, đổi ra tiền, quà tặng hay chuyển cho người khác.',
            'They have no monetary value and cannot be bought, sold, exchanged for money or gifts, or transferred to anyone else.',
            '金銭的価値はなく、売買、現金や景品との交換、他人への譲渡はできません。',
            '금전적 가치가 없으며 사고팔거나 돈·선물로 바꾸거나 다른 사람에게 넘길 수 없어요.',
            '它们没有货币价值，不能买卖、兑换成现金或礼品，也不能转让给他人。',
            'ไม่มีมูลค่าเป็นเงิน ซื้อขาย แลกเป็นเงินหรือของรางวัล หรือโอนให้ผู้อื่นไม่ได้']
        ] },
      { e: '✅', h: ['Sử dụng đúng mục đích', 'Acceptable use', '禁止事項', '올바른 이용', '合理使用', 'การใช้งานที่เหมาะสม'],
        p: ['Bạn đồng ý không:', 'You agree not to:', '以下の行為を行わないことに同意するものとします。', '다음 행위를 하지 않는 데 동의해요.', '你同意不会：', 'คุณตกลงว่าจะไม่:'],
        li: [
          ['Dùng hình ảnh, mã đơn hay màn hình theo dõi đơn để khiến người khác tin rằng đã có đơn hàng hoặc giao dịch thật.',
            'Use screenshots, order codes or tracking screens to make others believe a real order or transaction took place.',
            '画像・注文番号・配達状況の画面を使って、実際の注文や取引があったと他人に信じ込ませること。',
            '이미지, 주문 번호, 배달 추적 화면을 이용해 실제 주문이나 거래가 있었다고 다른 사람을 속이는 것.',
            '利用截图、订单号或追踪页面让他人相信发生了真实的订单或交易；',
            'ใช้ภาพหน้าจอ รหัสคำสั่งซื้อ หรือหน้าติดตามคำสั่งซื้อเพื่อทำให้ผู้อื่นเชื่อว่ามีคำสั่งซื้อหรือธุรกรรมจริง'],
          ['Can thiệp, tấn công, gửi yêu cầu tự động hàng loạt hoặc làm gián đoạn trang và máy chủ đếm lượt truy cập, thông báo.',
            'Tamper with, attack, flood with automated requests or disrupt the site or its visit-counter and notification servers.',
            'サイトや訪問数・通知用のサーバーへの改ざん、攻撃、大量の自動リクエスト送信、妨害行為。',
            '사이트나 방문자 수·알림 서버를 조작, 공격하거나 자동 요청을 대량으로 보내거나 방해하는 것.',
            '篡改、攻击、发送大量自动请求或干扰网站及其访问量统计与通知服务器；',
            'แทรกแซง โจมตี ส่งคำขออัตโนมัติจำนวนมาก หรือรบกวนเว็บและเซิร์ฟเวอร์นับผู้เข้าชมและการแจ้งเตือน'],
          ['Sử dụng trang vào bất kỳ mục đích trái pháp luật nào.',
            'Use the site for any unlawful purpose.',
            '法令に違反する目的での利用。',
            '불법적인 목적으로 사이트를 이용하는 것.',
            '将网站用于任何违法目的。',
            'ใช้เว็บเพื่อวัตถุประสงค์ที่ผิดกฎหมายใด ๆ']
        ] },
      { e: '💾', h: ['Dữ liệu của bạn', 'Your data', 'あなたのデータ', '여러분의 데이터', '你的数据', 'ข้อมูลของคุณ'],
        li: [
          ['Dữ liệu được lưu trên thiết bị của bạn. Xóa dữ liệu trình duyệt, gỡ trình duyệt hay đổi máy có thể làm mất dữ liệu và không khôi phục được.',
            'Your data is stored on your device. Clearing browser data, uninstalling the browser or changing devices may erase it permanently.',
            'データはお使いの端末に保存されます。ブラウザのデータ消去、ブラウザの削除、機種変更によってデータが失われ、復元できない場合があります。',
            '데이터는 여러분의 기기에 저장돼요. 브라우저 데이터 삭제, 브라우저 제거, 기기 변경 시 데이터가 사라져 복구할 수 없을 수 있어요.',
            '数据保存在你的设备上。清除浏览器数据、卸载浏览器或更换设备可能会导致数据丢失且无法恢复。',
            'ข้อมูลเก็บอยู่บนอุปกรณ์ของคุณ การล้างข้อมูลเบราว์เซอร์ ถอนการติดตั้งเบราว์เซอร์ หรือเปลี่ยนเครื่องอาจทำให้ข้อมูลหายถาวร'],
          ['Cách trang xử lý dữ liệu được nêu trong {P}.',
            'How the site handles data is described in the {P}.',
            'データの取り扱いについては{P}をご覧ください。',
            '데이터 처리 방식은 {P}에 나와 있어요.',
            '网站如何处理数据，详见{P}。',
            'วิธีที่เว็บจัดการข้อมูลอธิบายไว้ใน{P}']
        ] },
      { e: '©️', h: ['Sở hữu trí tuệ', 'Intellectual property', '知的財産', '지식재산권', '知识产权', 'ทรัพย์สินทางปัญญา'],
        li: [
          ['Giao diện, mã nguồn, tên và biểu tượng Giao Ăn Ngon thuộc về người làm trang.',
            'The design, source code, name and icon of Giao Ăn Ngon belong to the site\'s creator.',
            'Giao Ăn Ngonのデザイン・ソースコード・名称・アイコンはサイト作成者に帰属します。',
            'Giao Ăn Ngon의 디자인, 소스 코드, 이름, 아이콘은 사이트 제작자에게 있어요.',
            'Giao Ăn Ngon 的界面、源代码、名称和图标归网站作者所有。',
            'การออกแบบ ซอร์สโค้ด ชื่อ และไอคอนของ Giao Ăn Ngon เป็นของผู้สร้างเว็บ'],
          ['Hình ảnh món ăn và biểu tượng emoji thuộc quyền của chủ sở hữu tương ứng, chỉ dùng để minh họa.',
            'Dish photos and emoji belong to their respective owners and are used for illustration only.',
            '料理の画像や絵文字はそれぞれの権利者に帰属し、説明目的でのみ使用しています。',
            '메뉴 사진과 이모지는 각 권리자에게 있으며 설명용으로만 사용해요.',
            '菜品图片和表情符号归各自所有者所有，仅用于展示说明。',
            'รูปภาพอาหารและอีโมจิเป็นของเจ้าของแต่ละราย ใช้เพื่อประกอบเท่านั้น']
        ] },
      { e: '📲', h: ['Ứng dụng web và thông báo', 'Web app and notifications', 'ウェブアプリと通知', '웹 앱과 알림', '网页应用与通知', 'เว็บแอปและการแจ้งเตือน'],
        li: [
          ['Việc cài ứng dụng web và nhận thông báo phụ thuộc vào trình duyệt và hệ điều hành; một số thiết bị có thể không hỗ trợ đầy đủ.',
            'Installing the web app and receiving notifications depend on your browser and operating system; some devices may not fully support them.',
            'ウェブアプリのインストールや通知の受信は、ブラウザやOSによって異なり、一部の端末では完全に対応していない場合があります。',
            '웹 앱 설치와 알림 수신은 브라우저와 운영체제에 따라 달라서 일부 기기에서는 완전히 지원되지 않을 수 있어요.',
            '安装网页应用和接收通知取决于你的浏览器和操作系统，部分设备可能无法完全支持。',
            'การติดตั้งเว็บแอปและการรับการแจ้งเตือนขึ้นอยู่กับเบราว์เซอร์และระบบปฏิบัติการ บางอุปกรณ์อาจรองรับไม่ครบ'],
          ['Bạn có thể gỡ ứng dụng hoặc tắt thông báo bất cứ lúc nào.',
            'You can uninstall the app or turn off notifications at any time.',
            'アプリの削除や通知のオフはいつでもできます。',
            '언제든 앱을 삭제하거나 알림을 끌 수 있어요.',
            '你可以随时卸载应用或关闭通知。',
            'คุณถอนการติดตั้งแอปหรือปิดการแจ้งเตือนได้ทุกเมื่อ']
        ] },
      { e: '⚠️', h: ['Không bảo đảm', 'No warranty', '免責事項', '보증의 부인', '免责声明', 'การไม่รับประกัน'],
        li: [
          ['Trang được cung cấp “nguyên trạng” và có thể bị gián đoạn, thay đổi hoặc ngừng bất cứ lúc nào mà không cần báo trước.',
            'The site is provided “as is” and may be interrupted, changed or discontinued at any time without notice.',
            '本サイトは「現状のまま」提供され、予告なく中断・変更・終了する場合があります。',
            '사이트는 “있는 그대로” 제공되며 예고 없이 중단, 변경, 종료될 수 있어요.',
            '本网站按“现状”提供，可能随时中断、更改或停止，恕不另行通知。',
            'เว็บนี้ให้บริการ “ตามสภาพ” และอาจหยุดชะงัก เปลี่ยนแปลง หรือยุติได้ทุกเมื่อโดยไม่ต้องแจ้งล่วงหน้า'],
          ['Trong phạm vi pháp luật cho phép, người làm trang không chịu trách nhiệm về thiệt hại phát sinh từ việc sử dụng trang, kể cả mất dữ liệu.',
            'To the extent permitted by law, the site\'s creator is not liable for any damage arising from use of the site, including loss of data.',
            '法令で認められる範囲において、サイト作成者は、データの消失を含め、本サイトの利用によって生じた損害について責任を負いません。',
            '법이 허용하는 범위에서 사이트 제작자는 데이터 손실을 포함해 사이트 이용으로 생긴 손해에 책임지지 않아요.',
            '在法律允许的范围内，网站作者不对因使用本网站而产生的任何损失（包括数据丢失）承担责任。',
            'ภายในขอบเขตที่กฎหมายอนุญาต ผู้สร้างเว็บไม่รับผิดชอบต่อความเสียหายใด ๆ จากการใช้เว็บ รวมถึงการสูญหายของข้อมูล']
        ] },
      { e: '📝', h: ['Thay đổi điều khoản', 'Changes to these terms', '規約の変更', '약관 변경', '条款变更', 'การเปลี่ยนแปลงข้อกำหนด'],
        li: [
          ['Điều khoản có thể được cập nhật; ngày cập nhật được ghi ở đầu trang. Tiếp tục sử dụng sau khi cập nhật nghĩa là bạn chấp nhận điều khoản mới.',
            'These terms may be updated; the update date is shown at the top of this page. Continuing to use the site after an update means you accept the new terms.',
            '本規約は更新される場合があり、更新日はこのページの上部に記載します。更新後も利用を続けた場合、新しい規約に同意したものとみなします。',
            '약관은 업데이트될 수 있으며 업데이트 날짜는 페이지 상단에 표시돼요. 업데이트 후 계속 이용하면 새 약관에 동의한 것으로 봐요.',
            '本条款可能会更新，更新日期显示在页面顶部。更新后继续使用即表示你接受新条款。',
            'ข้อกำหนดอาจมีการปรับปรุง วันที่ปรับปรุงแสดงอยู่ด้านบนของหน้านี้ การใช้งานต่อหลังการปรับปรุงถือว่าคุณยอมรับข้อกำหนดใหม่']
        ] },
      { e: '💬', h: ['Liên hệ', 'Contact', 'お問い合わせ', '문의', '联系我们', 'ติดต่อ'],
        li: [
          ['Mọi góp ý hoặc câu hỏi, vui lòng liên hệ qua GitHub: {G}.',
            'For feedback or questions, please get in touch on GitHub: {G}.',
            'ご意見・ご質問はGitHubからお寄せください：{G}',
            '의견이나 문의는 GitHub로 보내 주세요: {G}',
            '如有建议或疑问，请通过 GitHub 联系：{G}',
            'ข้อเสนอแนะหรือคำถาม ติดต่อได้ทาง GitHub: {G}']
        ] }
    ]
  }
};

/* ---------- Hướng dẫn cài ứng dụng theo từng trình duyệt ---------- */
const INST_TXT = {
  iosSafari: [
    ['Bấm nút Chia sẻ <b>⬆︎</b> ở thanh công cụ của Safari.', 'Tap the Share button <b>⬆︎</b> in Safari\'s toolbar.', 'Safariのツールバーにある共有ボタン<b>⬆︎</b>をタップします。', 'Safari 도구 막대의 공유 버튼 <b>⬆︎</b>을 누르세요.', '点按 Safari 工具栏中的分享按钮<b>⬆︎</b>。', 'แตะปุ่มแชร์ <b>⬆︎</b> ในแถบเครื่องมือของ Safari'],
    ['Kéo xuống và chọn <b>Thêm vào MH chính</b>.', 'Scroll down and choose <b>Add to Home Screen</b>.', '下にスクロールして<b>ホーム画面に追加</b>を選びます。', '아래로 내려 <b>홈 화면에 추가</b>를 선택하세요.', '向下滑动并选择<b>添加到主屏幕</b>。', 'เลื่อนลงแล้วเลือก<b>เพิ่มไปยังหน้าจอโฮม</b>'],
    ['Bấm <b>Thêm</b>. Biểu tượng Giao Ăn Ngon xuất hiện trên Màn hình chính và mở toàn màn hình như ứng dụng.', 'Tap <b>Add</b>. The Giao Ăn Ngon icon appears on your Home Screen and opens full screen like an app.', '<b>追加</b>をタップします。ホーム画面にGiao Ăn Ngonのアイコンが表示され、アプリのように全画面で開きます。', '<b>추가</b>를 누르세요. 홈 화면에 Giao Ăn Ngon 아이콘이 생기고 앱처럼 전체 화면으로 열려요.', '点按<b>添加</b>。主屏幕上会出现 Giao Ăn Ngon 图标，并像应用一样全屏打开。', 'แตะ<b>เพิ่ม</b> ไอคอน Giao Ăn Ngon จะปรากฏบนหน้าจอโฮมและเปิดเต็มจอเหมือนแอป']
  ],
  iosNote: ['iPhone/iPad không dùng file APK; đây là cách cài ứng dụng web chính thức của Apple.', 'iPhone/iPad don\'t use APK files; this is Apple\'s official way to install a web app.', 'iPhone/iPadではAPKファイルは使われません。これがAppleの公式なウェブアプリのインストール方法です。', 'iPhone/iPad는 APK 파일을 사용하지 않아요. 이것이 Apple의 공식 웹 앱 설치 방법이에요.', 'iPhone/iPad 不使用 APK 文件，这是 Apple 官方的网页应用安装方式。', 'iPhone/iPad ไม่ใช้ไฟล์ APK นี่คือวิธีติดตั้งเว็บแอปอย่างเป็นทางการของ Apple'],
  iosOther: [
    ['Bấm {L:Sao chép link} bên dưới.', 'Tap {L:Sao chép link} below.', '下の{L:Sao chép link}をタップします。', '아래 {L:Sao chép link}를 누르세요.', '点按下方的{L:Sao chép link}。', 'แตะ{L:Sao chép link}ด้านล่าง'],
    ['Mở <b>Safari</b> và dán liên kết vào thanh địa chỉ.', 'Open <b>Safari</b> and paste the link into the address bar.', '<b>Safari</b>を開き、アドレスバーにリンクを貼り付けます。', '<b>Safari</b>를 열고 주소창에 링크를 붙여 넣으세요.', '打开 <b>Safari</b>，将链接粘贴到地址栏。', 'เปิด <b>Safari</b> แล้ววางลิงก์ในแถบที่อยู่'],
    ['Trong Safari, bấm Chia sẻ <b>⬆︎</b> → <b>Thêm vào MH chính</b> → <b>Thêm</b>.', 'In Safari, tap Share <b>⬆︎</b> → <b>Add to Home Screen</b> → <b>Add</b>.', 'Safariで共有<b>⬆︎</b> → <b>ホーム画面に追加</b> → <b>追加</b>をタップします。', 'Safari에서 공유 <b>⬆︎</b> → <b>홈 화면에 추가</b> → <b>추가</b>를 누르세요.', '在 Safari 中点按分享<b>⬆︎</b> → <b>添加到主屏幕</b> → <b>添加</b>。', 'ใน Safari แตะแชร์ <b>⬆︎</b> → <b>เพิ่มไปยังหน้าจอโฮม</b> → <b>เพิ่ม</b>']
  ],
  inApp: [
    ['Bấm {L:Mở bằng Chrome} bên dưới (hoặc menu <b>⋮</b> → <b>Mở bằng trình duyệt</b>).', 'Tap {L:Mở bằng Chrome} below (or menu <b>⋮</b> → <b>Open in browser</b>).', '下の{L:Mở bằng Chrome}をタップします（またはメニュー<b>⋮</b> → <b>ブラウザで開く</b>）。', '아래 {L:Mở bằng Chrome}를 누르세요(또는 메뉴 <b>⋮</b> → <b>브라우저에서 열기</b>).', '点按下方的{L:Mở bằng Chrome}（或菜单<b>⋮</b> → <b>在浏览器中打开</b>）。', 'แตะ{L:Mở bằng Chrome}ด้านล่าง (หรือเมนู <b>⋮</b> → <b>เปิดในเบราว์เซอร์</b>)'],
    ['Trong Chrome, bấm {L:Cài đặt ứng dụng} trên trang này để cài ứng dụng thật.', 'In Chrome, tap {L:Cài đặt ứng dụng} on this page to install the real app.', 'Chromeでこのページの{L:Cài đặt ứng dụng}をタップすると、本物のアプリがインストールされます。', 'Chrome에서 이 페이지의 {L:Cài đặt ứng dụng}을 누르면 실제 앱이 설치돼요.', '在 Chrome 中点按本页的{L:Cài đặt ứng dụng}，即可安装真正的应用。', 'ใน Chrome แตะ{L:Cài đặt ứng dụng}ในหน้านี้เพื่อติดตั้งแอปจริง']
  ],
  inAppNote: ['Trình duyệt bên trong Zalo, Facebook, Messenger… không cho cài ứng dụng.', 'Browsers inside Zalo, Facebook, Messenger… can\'t install apps.', 'Zalo・Facebook・Messengerなどのアプリ内ブラウザではアプリをインストールできません。', 'Zalo, Facebook, Messenger 등의 인앱 브라우저에서는 앱을 설치할 수 없어요.', 'Zalo、Facebook、Messenger 等应用内置的浏览器无法安装应用。', 'เบราว์เซอร์ภายใน Zalo, Facebook, Messenger… ไม่สามารถติดตั้งแอปได้'],
  chrome: [
    ['Bấm nút menu <b>⋮</b> ở góc trên bên phải của Chrome.', 'Tap the <b>⋮</b> menu in the top-right corner of Chrome.', 'Chrome右上の<b>⋮</b>メニューをタップします。', 'Chrome 오른쪽 위의 <b>⋮</b> 메뉴를 누르세요.', '点按 Chrome 右上角的<b>⋮</b>菜单。', 'แตะเมนู <b>⋮</b> ที่มุมขวาบนของ Chrome'],
    ['Chọn <b>Cài đặt ứng dụng</b>, rồi bấm <b>Cài đặt</b>.', 'Choose <b>Install app</b>, then tap <b>Install</b>.', '<b>アプリをインストール</b>を選び、<b>インストール</b>をタップします。', '<b>앱 설치</b>를 선택한 뒤 <b>설치</b>를 누르세요.', '选择<b>安装应用</b>，然后点按<b>安装</b>。', 'เลือก<b>ติดตั้งแอป</b> แล้วแตะ<b>ติดตั้ง</b>'],
    ['Chờ vài giây: Chrome tạo ứng dụng thật (WebAPK) và đặt biểu tượng lên màn hình chính, trong danh sách ứng dụng.', 'Wait a few seconds: Chrome builds the real app (WebAPK) and puts its icon on your home screen and in the app drawer.', '数秒待つと、Chromeが本物のアプリ（WebAPK）を作成し、ホーム画面とアプリ一覧にアイコンを追加します。', '몇 초 기다리면 Chrome이 실제 앱(WebAPK)을 만들어 홈 화면과 앱 목록에 아이콘을 추가해요.', '稍等几秒：Chrome 会生成真正的应用（WebAPK），并把图标放到主屏幕和应用列表中。', 'รอสักครู่: Chrome จะสร้างแอปจริง (WebAPK) และวางไอคอนบนหน้าจอโฮมและในรายการแอป']
  ],
  chromeNote: ['Nếu menu chỉ có <b>Thêm vào màn hình chính</b> mà không có <b>Cài đặt ứng dụng</b>, hãy cập nhật Chrome rồi tải lại trang. Máy không có Google Play thì Chrome chỉ tạo được lối tắt.', 'If the menu only shows <b>Add to home screen</b> and not <b>Install app</b>, update Chrome and reload the page. On devices without Google Play, Chrome can only create a shortcut.', 'メニューに<b>アプリをインストール</b>がなく<b>ホーム画面に追加</b>だけの場合は、Chromeを更新してページを再読み込みしてください。Google Playのない端末では、Chromeはショートカットしか作成できません。', '메뉴에 <b>앱 설치</b> 없이 <b>홈 화면에 추가</b>만 있다면 Chrome을 업데이트하고 페이지를 새로고침하세요. Google Play가 없는 기기에서는 Chrome이 바로가기만 만들 수 있어요.', '如果菜单中只有<b>添加到主屏幕</b>而没有<b>安装应用</b>，请更新 Chrome 并刷新页面。没有 Google Play 的设备上，Chrome 只能创建快捷方式。', 'หากเมนูมีแค่<b>เพิ่มลงในหน้าจอหลัก</b>แต่ไม่มี<b>ติดตั้งแอป</b> ให้อัปเดต Chrome แล้วโหลดหน้าใหม่ บนเครื่องที่ไม่มี Google Play Chrome จะสร้างได้เพียงทางลัด'],
  samsung: [
    ['Bấm biểu tượng cài đặt <b>⤓</b> trên thanh địa chỉ, hoặc menu <b>≡</b> → <b>Thêm trang vào</b> → <b>Màn hình chính</b>.', 'Tap the install icon <b>⤓</b> in the address bar, or menu <b>≡</b> → <b>Add page to</b> → <b>Home screen</b>.', 'アドレスバーのインストールアイコン<b>⤓</b>をタップするか、メニュー<b>≡</b> → <b>ページを追加</b> → <b>ホーム画面</b>を選びます。', '주소창의 설치 아이콘 <b>⤓</b>을 누르거나 메뉴 <b>≡</b> → <b>현재 페이지 추가</b> → <b>홈 화면</b>을 선택하세요.', '点按地址栏中的安装图标<b>⤓</b>，或菜单<b>≡</b> → <b>添加页面至</b> → <b>主屏幕</b>。', 'แตะไอคอนติดตั้ง <b>⤓</b> ในแถบที่อยู่ หรือเมนู <b>≡</b> → <b>เพิ่มหน้าไปที่</b> → <b>หน้าจอหลัก</b>'],
    ['Bấm <b>Cài đặt</b>. Samsung Internet sẽ cài thành ứng dụng thật (WebAPK).', 'Tap <b>Install</b>. Samsung Internet installs it as a real app (WebAPK).', '<b>インストール</b>をタップすると、Samsung Internetが本物のアプリ（WebAPK）としてインストールします。', '<b>설치</b>를 누르면 삼성 인터넷이 실제 앱(WebAPK)으로 설치해요.', '点按<b>安装</b>，三星浏览器会将其安装为真正的应用（WebAPK）。', 'แตะ<b>ติดตั้ง</b> Samsung Internet จะติดตั้งเป็นแอปจริง (WebAPK)']
  ],
  androidOther: [
    ['Để cài ứng dụng thật (WebAPK), hãy mở trang này bằng <b>Google Chrome</b>: bấm {L:Mở bằng Chrome} bên dưới.', 'To install the real app (WebAPK), open this page in <b>Google Chrome</b>: tap {L:Mở bằng Chrome} below.', '本物のアプリ（WebAPK）をインストールするには、このページを<b>Google Chrome</b>で開いてください。下の{L:Mở bằng Chrome}をタップします。', '실제 앱(WebAPK)을 설치하려면 이 페이지를 <b>Google Chrome</b>에서 여세요. 아래 {L:Mở bằng Chrome}를 누르면 돼요.', '要安装真正的应用（WebAPK），请用 <b>Google Chrome</b> 打开本页：点按下方的{L:Mở bằng Chrome}。', 'หากต้องการติดตั้งแอปจริง (WebAPK) ให้เปิดหน้านี้ด้วย <b>Google Chrome</b> โดยแตะ{L:Mở bằng Chrome}ด้านล่าง'],
    ['Trong Chrome, bấm {L:Cài đặt ứng dụng} trên trang này để cài ứng dụng thật.', 'In Chrome, tap {L:Cài đặt ứng dụng} on this page to install the real app.', 'Chromeでこのページの{L:Cài đặt ứng dụng}をタップすると、本物のアプリがインストールされます。', 'Chrome에서 이 페이지의 {L:Cài đặt ứng dụng}을 누르면 실제 앱이 설치돼요.', '在 Chrome 中点按本页的{L:Cài đặt ứng dụng}，即可安装真正的应用。', 'ใน Chrome แตะ{L:Cài đặt ứng dụng}ในหน้านี้เพื่อติดตั้งแอปจริง']
  ],
  desktop: [
    ['Bấm biểu tượng cài đặt <b>⊕</b> ở cuối thanh địa chỉ.', 'Click the install icon <b>⊕</b> at the right end of the address bar.', 'アドレスバー右端のインストールアイコン<b>⊕</b>をクリックします。', '주소창 오른쪽 끝의 설치 아이콘 <b>⊕</b>을 클릭하세요.', '点击地址栏右端的安装图标<b>⊕</b>。', 'คลิกไอคอนติดตั้ง <b>⊕</b> ที่ปลายขวาของแถบที่อยู่'],
    ['Hoặc mở menu <b>⋮</b> / <b>…</b> → <b>Cài đặt Giao Ăn Ngon</b> (trong Edge: <b>Ứng dụng</b> → <b>Cài đặt trang này dưới dạng ứng dụng</b>).', 'Or open the <b>⋮</b> / <b>…</b> menu → <b>Install Giao Ăn Ngon</b> (in Edge: <b>Apps</b> → <b>Install this site as an app</b>).', 'または<b>⋮</b>/<b>…</b>メニュー → <b>Giao Ăn Ngonをインストール</b>（Edgeでは<b>アプリ</b> → <b>このサイトをアプリとしてインストール</b>）。', '또는 <b>⋮</b>/<b>…</b> 메뉴 → <b>Giao Ăn Ngon 설치</b>(Edge: <b>앱</b> → <b>이 사이트를 앱으로 설치</b>).', '或打开<b>⋮</b>/<b>…</b>菜单 → <b>安装 Giao Ăn Ngon</b>（Edge 中：<b>应用</b> → <b>将此站点作为应用安装</b>）。', 'หรือเปิดเมนู <b>⋮</b> / <b>…</b> → <b>ติดตั้ง Giao Ăn Ngon</b> (ใน Edge: <b>แอป</b> → <b>ติดตั้งไซต์นี้เป็นแอป</b>)'],
    ['Ứng dụng mở trong cửa sổ riêng và có trong menu Start / Launchpad.', 'The app opens in its own window and appears in your Start menu / Launchpad.', 'アプリは専用ウィンドウで開き、スタートメニュー/Launchpadにも表示されます。', '앱은 별도 창에서 열리고 시작 메뉴/Launchpad에도 표시돼요.', '应用会在独立窗口中打开，并出现在开始菜单/启动台中。', 'แอปจะเปิดในหน้าต่างของตัวเองและแสดงในเมนู Start / Launchpad']
  ],
  macSafari: [
    ['Trong Safari (macOS Sonoma trở lên), chọn menu <b>Tệp</b> → <b>Thêm vào Dock</b>.', 'In Safari (macOS Sonoma or later), choose <b>File</b> → <b>Add to Dock</b>.', 'Safari（macOS Sonoma以降）で<b>ファイル</b> → <b>Dockに追加</b>を選びます。', 'Safari(macOS Sonoma 이상)에서 <b>파일</b> → <b>Dock에 추가</b>를 선택하세요.', '在 Safari（macOS Sonoma 或更高版本）中选择<b>文件</b> → <b>添加到程序坞</b>。', 'ใน Safari (macOS Sonoma ขึ้นไป) เลือก<b>ไฟล์</b> → <b>เพิ่มไปยัง Dock</b>']
  ],
  desktopOther: [
    ['Trình duyệt này chưa hỗ trợ cài ứng dụng web. Hãy mở trang bằng <b>Chrome</b> hoặc <b>Edge</b> rồi bấm {L:Cài đặt ứng dụng}.', 'This browser doesn\'t support installing web apps yet. Open the page in <b>Chrome</b> or <b>Edge</b> and click {L:Cài đặt ứng dụng}.', 'このブラウザはウェブアプリのインストールに対応していません。<b>Chrome</b>または<b>Edge</b>で開き、{L:Cài đặt ứng dụng}をクリックしてください。', '이 브라우저는 아직 웹 앱 설치를 지원하지 않아요. <b>Chrome</b> 또는 <b>Edge</b>에서 열고 {L:Cài đặt ứng dụng}을 클릭하세요.', '此浏览器暂不支持安装网页应用。请用 <b>Chrome</b> 或 <b>Edge</b> 打开本页，再点击{L:Cài đặt ứng dụng}。', 'เบราว์เซอร์นี้ยังไม่รองรับการติดตั้งเว็บแอป โปรดเปิดหน้านี้ด้วย <b>Chrome</b> หรือ <b>Edge</b> แล้วคลิก{L:Cài đặt ứng dụng}']
  ],
  reinstall: ['Lỡ xóa ứng dụng? Chỉ cần mở lại trang này và cài lại như trên — ứng dụng được cài mới hoàn toàn, không phải lối tắt.', 'Deleted the app by mistake? Just open this page again and install as above — you get a fresh, full install, not a shortcut.', '誤ってアプリを削除しても、このページをもう一度開いて上記の手順で入れ直すだけで、ショートカットではなく完全な形で再インストールされます。', '실수로 앱을 삭제했나요? 이 페이지를 다시 열고 위와 같이 설치하면 바로가기가 아닌 완전한 앱으로 다시 설치돼요.', '不小心删除了应用？只需重新打开本页并按上述步骤安装，即可完整重新安装，而不是快捷方式。', 'เผลอลบแอป? เพียงเปิดหน้านี้อีกครั้งแล้วติดตั้งตามข้างต้น จะได้แอปที่ติดตั้งใหม่ครบถ้วน ไม่ใช่ทางลัด']
};

/* ---------- Cài đặt ứng dụng web (Android: WebAPK thật, không phải lối tắt) ----------
   - Chrome / Samsung Internet / Edge máy tính bắn sự kiện beforeinstallprompt → nút gọi prompt() thật.
   - Đã cài: trình duyệt không bắn sự kiện nữa; getInstalledRelatedApps() xác nhận (Android/Windows).
   - Lỡ xóa ứng dụng: trình duyệt bắn lại beforeinstallprompt → nút trở về "Cài đặt ứng dụng".
   - Trình duyệt không hỗ trợ cài trực tiếp (Safari, Firefox, trình duyệt trong Zalo/Facebook…) → hướng dẫn đúng máy. */
var bipEvt = null, instBusy = false, relApp = false;
const UA = navigator.userAgent || '';
const IS_IOS = /iPad|iPhone|iPod/.test(UA) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IS_ANDROID = /Android/i.test(UA);
const IN_APP = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Zalo|Line\/|TikTok|musical_ly|BytedanceWebview|Messenger|MicroMessenger|Snapchat|; wv\)/i.test(UA);
const IS_SAMSUNG = /SamsungBrowser/i.test(UA);
const IS_EDGE = /Edg(A|iOS)?\//.test(UA);
const IS_OPERA = /OPR\/|OPT\/|Opera/.test(UA);
const IS_CHROME = /Chrome\/|CriOS/.test(UA) && !IS_EDGE && !IS_SAMSUNG && !IS_OPERA && !IN_APP && !/YaBrowser|UCBrowser|CocCoc|Vivaldi|MiuiBrowser|HeyTap|Brave/i.test(UA);
const IS_SAFARI = /Safari\//.test(UA) && !/Chrome|CriOS|Chromium|FxiOS|EdgiOS|OPiOS|Android/.test(UA) && !IN_APP;
const mqIs = (q) => { try { return matchMedia(q).matches; } catch (e) { return false; } };
/* Đang chạy trong ứng dụng đã cài (không phải tab trình duyệt) */
function isApp() {
  return ['standalone', 'fullscreen', 'minimal-ui', 'window-controls-overlay'].some((m) => mqIs(`(display-mode: ${m})`)) ||
    navigator.standalone === true || String(document.referrer).startsWith('android-app://');
}
function markInstalled() { if (!S.inst) { S.inst = now(); save(); } }
/* app: đang mở bằng ứng dụng · ready: cài được ngay · installed: đã cài · manual: cần làm theo hướng dẫn */
function instState() {
  if (isApp()) return 'app';
  if (bipEvt) return 'ready';
  if (relApp || S.inst) return 'installed';
  return 'manual';
}
function instPlat() {
  if (IS_IOS) return IS_SAFARI ? 'iosSafari' : 'iosOther';
  if (IS_ANDROID) {
    if (IN_APP) return 'inApp';
    if (IS_SAMSUNG) return 'samsung';
    if (IS_CHROME) return 'chrome';
    return 'androidOther';
  }
  if (IS_SAFARI) return 'macSafari';
  if (/Chrome\/|Edg\//.test(UA) && !/Firefox/.test(UA)) return 'desktop';
  return 'desktopOther';
}
/* Mở đúng trang này bằng Google Chrome trên Android (thoát trình duyệt bên trong Zalo/Facebook…) */
const chromeIntent = () => 'intent://' + appBase().replace(/^https?:\/\//, '') + '#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=' + encodeURIComponent(appBase()) + ';end';

/* Thay {L:khóa}, {G}, {P} trong nội dung tài liệu */
function docText(s) {
  return String(s)
    .replace(/\{L:([^}]+)\}/g, (_, k) => `<b>${esc(t(k))}</b>`)
    .replace('{G}', `<a href="${DOC_GH}" target="_blank" rel="noopener">github.com/logue24</a>`)
    .replace('{P}', `<a href="#/privacy" data-go="#/privacy">${esc(nx(DOCS.privacy.h))}</a>`);
}
const instIcon = (n = 48) => `<img class="inst-ic" src="icon-192.png" alt="" width="${n}" height="${n}" decoding="async">`;
function instPanelIn(st) {
  const help = `<button class="inst-lk" data-act="inst-help">${t('Hướng dẫn cài đặt')} ${ic('right')}</button>`;
  if (st === 'app') return `${instIcon()}<div class="inst-tx"><b>${t('Đang dùng ứng dụng đã cài')}</b><span>${t('Ứng dụng Giao Ăn Ngon')}</span></div><span class="inst-ok">${ic('checkc')}</span>`;
  if (st === 'installed') return `${instIcon()}<div class="inst-tx"><b>${t('Đã cài đặt')} ✓</b><span>${t('Đã cài trên máy này – mở bằng biểu tượng trên màn hình chính.')}</span>${help}</div>
    <button class="btn btn-soft inst-go" data-act="install">${ic('refresh')} ${t('Cài lại')}</button>`;
  return `${instIcon()}<div class="inst-tx"><b>${t('Ứng dụng Giao Ăn Ngon')}</b><span>${t('Cài ứng dụng để mở nhanh từ màn hình chính và dùng cả khi không có mạng.')}</span>${help}</div>
    <button class="btn btn-red inst-go" data-act="install">${ic('download')} ${t('Cài đặt ứng dụng')}</button>`;
}
function instPanel() { const st = instState(); return `<div class="inst-panel" data-inst="${st}">${instPanelIn(st)}</div>`; }
/* Thẻ mời cài trên Trang chủ: chỉ hiện khi cài được và chưa bấm "Để sau" trong 14 ngày */
function instBannerHtml() {
  const st = instState();
  const ok = (st === 'ready' || (st === 'manual' && (IS_IOS || IS_ANDROID))) && now() - (S.instHide || 0) > 14 * 864e5;
  if (!ok) return '';
  return `<section class="inst-card" id="instBanner">
    <div class="inst-row">${instIcon(52)}<div class="inst-tx"><b>${t('Cài đặt ứng dụng')}</b><span>${t('Cài ứng dụng để mở nhanh từ màn hình chính và dùng cả khi không có mạng.')}</span></div>
      <button class="inst-x" data-act="inst-hide" aria-label="${esc(t('Để sau'))}">${ic('x')}</button></div>
    <div class="inst-acts"><button class="btn btn-soft" data-act="inst-hide">${t('Để sau')}</button><button class="btn btn-red" data-act="install">${ic('download')} ${t('Cài đặt ứng dụng')}</button></div>
  </section>`;
}
function refreshInstall() {
  const st = instState();
  $$('.inst-panel').forEach((el) => { if (el.dataset.inst !== st) { el.dataset.inst = st; el.innerHTML = instPanelIn(st); } });
  const slot = $('#instSlot'); if (slot) slot.innerHTML = instBannerHtml();
  const hm = $('#instHelpSt'); if (hm) hm.innerHTML = instHelpTop();
  $$('[data-inst-ft]').forEach((el) => { el.hidden = st === 'app'; });
}
function instHelpTop() {
  const st = instState();
  if (st === 'app') return `<div class="inst-st ok">${ic('checkc')} ${t('Đang dùng ứng dụng đã cài')}</div>`;
  if (st === 'ready') return `<button class="btn btn-red inst-big" data-act="install">${ic('download')} ${t('Cài đặt ứng dụng')}</button>`;
  if (st === 'installed') return `<div class="inst-st ok">${ic('checkc')} ${t('Đã cài trên máy này – mở bằng biểu tượng trên màn hình chính.')}</div>`;
  return '';
}
function openInstallHelp() {
  const p = instPlat();
  const android = ['chrome', 'samsung', 'inApp', 'androidOther'].includes(p);
  const note = { iosSafari: 'iosNote', iosOther: 'iosNote', inApp: 'inAppNote', chrome: 'chromeNote' }[p];
  const steps = INST_TXT[p] || [];
  const btns = [];
  if (p === 'inApp' || p === 'androidOther') btns.push(`<a class="btn btn-red" href="${esc(chromeIntent())}">${ic('globe')} ${t('Mở bằng Chrome')}</a>`);
  if (p === 'iosOther' || p === 'inApp' || p === 'androidOther' || p === 'desktopOther') btns.push(`<button class="btn btn-soft" data-act="copylink">${ic('copy')} ${t('Sao chép link')}</button>`);
  modal(`<button class="m-x" data-act="close-modal" aria-label="${esc(t('Đóng'))}">${ic('x')}</button>
    <div class="inst-mh">${instIcon(56)}<div><b>${t('Hướng dẫn cài đặt')}</b><span>${android ? t('Cài thành ứng dụng thật (WebAPK), không phải lối tắt') : t('Ứng dụng Giao Ăn Ngon')}</span></div></div>
    <div id="instHelpSt">${instHelpTop()}</div>
    <ol class="inst-steps">${steps.map((s) => `<li>${docText(nx(s))}</li>`).join('')}</ol>
    ${note ? `<p class="inst-note">${ic('alert')}<span>${docText(nx(INST_TXT[note]))}</span></p>` : ''}
    ${btns.length ? `<div class="inst-mb">${btns.join('')}</div>` : ''}
    <p class="inst-re">${ic('refresh')}<span>${docText(nx(INST_TXT.reinstall))}</span></p>
    <button class="btn btn-ghost inst-close" data-act="close-modal">${t('Đóng')}</button>`, 'inst-mo');
}
async function doInstall() {
  if (isApp()) { toast(t('Đang dùng ứng dụng đã cài')); return; }
  if (!bipEvt) { openInstallHelp(); return; }
  if (instBusy) return;
  const e = bipEvt; instBusy = true;
  try {
    await e.prompt();
    const c = await e.userChoice;
    if (c && c.outcome === 'accepted') { markInstalled(); toast(t('Đang cài đặt…')); }
  } catch (err) { bipEvt = null; instBusy = false; refreshInstall(); openInstallHelp(); return; }
  /* Mỗi sự kiện chỉ gọi prompt() được một lần; trình duyệt sẽ bắn sự kiện mới khi cài lại được */
  bipEvt = null; instBusy = false;
  closeModal(true);
  refreshInstall();
}
async function checkRelated() {
  if (!navigator.getInstalledRelatedApps) return;
  try {
    const list = await navigator.getInstalledRelatedApps();
    const has = Array.isArray(list) && list.some((a) => a && a.platform === 'webapp');
    if (has !== relApp) { relApp = has; if (has) markInstalled(); refreshInstall(); }
  } catch (e) { /* bỏ qua */ }
}
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault(); /* tự hiện nút cài của trang thay cho thanh nhỏ mặc định */
  bipEvt = e; relApp = false;
  /* Trình duyệt cho cài lại nghĩa là ứng dụng đã bị gỡ */
  if (S.inst) { S.inst = 0; save(); }
  refreshInstall();
});
window.addEventListener('appinstalled', () => {
  bipEvt = null; markInstalled(); refreshInstall();
  toast(t('Đã cài đặt ứng dụng Giao Ăn Ngon'));
});
function initInstall() {
  if (isApp()) markInstalled();
  checkRelated();
  try {
    const m = matchMedia('(display-mode: standalone)');
    const f = () => refreshInstall();
    if (m.addEventListener) m.addEventListener('change', f); else if (m.addListener) m.addListener(f);
  } catch (e) { /* bỏ qua */ }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkRelated(); });
}

/* ---------- Trang tài liệu: Hướng dẫn · Quyền riêng tư · Điều khoản ---------- */
const DOC_KEYS = ['guide', 'privacy', 'terms'];
const DOC_ROUTE = { guide: '#/guide', privacy: '#/privacy', terms: '#/terms' };
const docDate = () => DOC_DATE.toLocaleDateString(loc(), { day: 'numeric', month: 'long', year: 'numeric' });
const docRow = (k) => { const D = DOCS[k]; return `<button class="gs-row doc-row" data-go="${DOC_ROUTE[k]}"><span class="gs-re">${D.e}</span><span class="gs-rn">${esc(nx(D.h))}<small>${esc(nx(D.sub))}</small></span>${ic('right')}</button>`; };
function supportHtml() {
  return `<div class="sec-h" style="margin-top:22px"><h2>${t('Ứng dụng & hỗ trợ')}</h2></div>
    <section class="gsum full sup stg" style="--d:60ms">
      ${instPanel()}
      <div class="gs-menu">${DOC_KEYS.map(docRow).join('')}</div>
    </section>`;
}
function ftLinks() {
  return `<nav class="ft-links" aria-label="${esc(t('Tài liệu khác'))}">
    <a href="#/guide" data-go="#/guide">${t('Hướng dẫn')}</a><a href="#/privacy" data-go="#/privacy">${t('Quyền riêng tư')}</a><a href="#/terms" data-go="#/terms">${t('Điều khoản')}</a><a href="#/guide" data-act="install" data-inst-ft ${isApp() ? 'hidden' : ''}>📲 ${t('Cài đặt ứng dụng')}</a>
  </nav>`;
}
function vDoc(key) {
  const D = DOCS[key];
  const sec = (s, i) => `<section class="doc-sec stg" style="--d:${Math.min(i, 6) * 30}ms" id="doc-${i}">
      <h3 class="doc-h"><span class="doc-n">${i + 1}</span><span class="doc-he">${s.e}</span><span>${esc(nx(s.h))}</span></h3>
      ${s.p ? `<p class="doc-p">${docText(nx(s.p))}</p>` : ''}
      ${s.li ? `<ul class="doc-ul">${s.li.map((x) => `<li>${docText(nx(x))}</li>`).join('')}</ul>` : ''}
      ${s.qa ? `<div class="doc-qa">${s.qa.map(([q, a]) => `<details class="qa"><summary>${esc(nx(q))}${ic('down')}</summary><p>${docText(nx(a))}</p></details>`).join('')}</div>` : ''}
      ${s.app ? instPanel() : ''}
    </section>`;
  return `${topbar(nx(D.h), { noCart: true })}
  <div class="${pageCls()} doc">
    <section class="doc-hero stg">
      <div class="doc-e">${D.e}</div>
      <h2 class="doc-t">${esc(nx(D.h))}</h2>
      <p class="doc-d">${docText(nx(D.d))}</p>
      <div class="doc-up">${ic('clock')} <span>${t('Cập nhật lần cuối: {d}', { d: docDate() })}</span></div>
    </section>
    <nav class="doc-toc stg" style="--d:30ms" aria-label="${esc(t('Mục lục'))}">
      <div class="doc-toc-h">${t('Mục lục')}</div>
      <div class="doc-toc-l">${D.s.map((s, i) => `<button class="doc-chip" data-act="doc-jump" data-v="${i}"><b>${i + 1}</b>${esc(nx(s.h))}</button>`).join('')}</div>
    </nav>
    ${D.s.map(sec).join('')}
    <section class="gsum full doc-more stg">
      <h2 class="gs-h">${t('Tài liệu khác')}</h2>
      <div class="gs-menu">${DOC_KEYS.filter((k) => k !== key).map(docRow).join('')}</div>
    </section>
    <div class="doc-end"><button class="btn btn-soft" data-act="doc-top">${ic('sortUp')} ${t('Lên đầu trang')}</button></div>
  </div>
  ${footer()}`;
}
function docJump(i) {
  const el = $('#doc-' + i);
  if (!el) return;
  const tb = $('.topbar');
  const y = el.getBoundingClientRect().top + window.scrollY - (tb ? tb.offsetHeight : 0) - 10;
  window.scrollTo({ top: Math.max(0, y), behavior: mqIs('(prefers-reduced-motion: reduce)') ? 'auto' : 'smooth' });
}

/* ---------- Khung nổi theo dõi đơn đang giao: emoji Shipper + đồng hồ + nút ✕ ---------- */
const PILL_ST = ['Đang xác nhận đơn', 'Đang chuẩn bị món', 'Đang trên đường'];
let pillKey = '', pillOutT = 0;
/* Đơn cần hiện: đang hoạt động, chưa bị ẩn, không phải đơn đang xem; giao sớm nhất lên trước */
function pillList(h) {
  if (navHidden(h) || h === '#/orders') return [];
  const hide = S.pillHide || [];
  const viewing = h.startsWith('#/order/') ? h.slice(8) : '';
  return activeOrders()
    .filter((o) => o.code !== viewing && !hide.includes(o.code))
    .sort((a, b) => (a.created + a.t3) - (b.created + b.t3));
}
const pillLeft = (o) => mmss(o.created + o.t3 - now());
function pillHtml(o, n) {
  const st = stageOf(o);
  return `<button type="button" class="op-main" data-act="op-go" data-v="${esc(o.code)}" aria-label="${esc(t('Theo dõi đơn hàng') + ' #' + o.code)}">
      <span class="op-e emj st${st}" aria-hidden="true">${esc(o.rider || '🛵')}${n > 1 ? `<span class="op-n">${n}</span>` : ''}</span>
      <span class="op-b"><b class="op-t">${pillLeft(o)}</b><small class="op-s">${esc(t('{s} — chạm để theo dõi', { s: t(PILL_ST[st]) }))}</small></span>
    </button>
    <button type="button" class="op-x" data-act="op-x" aria-label="${esc(t('Ẩn khung theo dõi đơn'))}">${ic('x')}</button>`;
}
function pillAway(el) {
  if (!el || el.classList.contains('out')) return;
  el.classList.add('out');
  clearTimeout(pillOutT);
  pillOutT = setTimeout(() => { if (el.classList.contains('out')) el.remove(); }, 320);
}
function refreshPill(h) {
  h = h || curRoute || routeNow();
  const list = pillList(h), o = list[0];
  let el = $('#oPill');
  if (!o) {
    pillKey = ''; document.body.classList.remove('has-pill');
    pillAway(el); return;
  }
  if (el && el.classList.contains('out')) { el.remove(); el = null; }
  if (!el) {
    el = document.createElement('div'); el.id = 'oPill'; el.className = 'opill';
    document.body.appendChild(el); pillKey = '';
  }
  const key = [L(), o.code, stageOf(o), list.length, o.rider].join('|');
  if (key !== pillKey) { pillKey = key; el.innerHTML = pillHtml(o, list.length); }
  else {
    const tm = el.querySelector('.op-t'), v = pillLeft(o);
    if (tm && tm.textContent !== v) tm.textContent = v;
  }
  document.body.classList.add('has-pill');
}

/* ---------- Điều hướng trang ---------- */
const app = $('#app');
const ROUTES = [
  [/^#\/?$/, () => vHome()],
  [/^#\/recent$/, () => vRecent()],
  [/^#\/search$/, () => vSearch()],
  [/^#\/account$/, () => vAccount()],
  [/^#\/orders$/, () => vOrders()],
  [/^#\/dish\/(\d+)$/, (m) => vDish(Number(m[1]))],
  [/^#\/cart$/, () => vCart()],
  [/^#\/checkout$/, () => vCheckout()],
  [/^#\/order\/([A-Z0-9-]{4,40})$/, (m) => vTrack(m[1])],
  [/^#\/shippers$/, () => vShippers()],
  [/^#\/flags$/, () => vFlags()],
  [/^#\/level$/, () => vLevel()],
  [/^#\/streak$/, () => vStreak()],
  [/^#\/missions$/, () => vMissions()],
  [/^#\/(guide|privacy|terms)$/, (m) => vDoc(m[1])]
];
let curRoute = null, isBack = false;
const scrollMemo = {};
const routeNow = () => (location.hash && location.hash !== '#' ? location.hash : '#/');

function render(soft = false) {
  let h = routeNow();
  /* Trang danh mục Bún/Mì/Phở, Cơm đã bỏ: link cũ → Trang chủ */
  if (h.startsWith('#/cat/')) { history.replaceState(history.state, '', '#/'); h = '#/'; }
  if (curRoute === '#/checkout' && h !== '#/checkout') saveDraft();
  if (!soft && curRoute) scrollMemo[curRoute] = window.scrollY;
  if (!soft && !h.startsWith('#/dish/')) UI.sel = null;
  UI.soft = soft;
  const keepY = window.scrollY;
  let html = null, matched = null;
  for (const [re, fn] of ROUTES) { const m = h.match(re); if (m) { matched = m; html = fn(m); break; } }
  if (html == null) html = vNotFound();
  app.innerHTML = html;
  document.body.dataset.route = (h.split('/')[1] || 'home');
  renderNav(h);
  refreshPill(h);
  if (h === '#/shippers' && !msDay().c) { gMark('col'); }
  const prev = curRoute;
  curRoute = h;
  /* Sau khi vẽ */
  if (h.startsWith('#/dish/') && matched && (!soft || prev !== h)) { const d = byId(matched[1]); if (d) addRecent(d.id); }
  if (h.startsWith('#/order/')) {
    const o = S.orders.find((x) => x.code === (matched && matched[1]));
    const cv = $('#mapCv');
    if (o && cv) MapView.start(cv, o);
  } else MapView.stop();
  if (UI.open.has('qr')) drawMiniQr();
  if (soft) window.scrollTo(0, keepY);
  else window.scrollTo(0, isBack && scrollMemo[h] ? scrollMemo[h] : 0);
  isBack = false;
  if (h === '#/search' && !soft && prev !== h) { const q = $('#q'); if (q && !UI.q) { try { q.focus({ preventScroll: true }); } catch (e) { q.focus(); } } }
  const title = h === '#/' ? BRAND + ' | ' + t('Đặt Đồ Ăn Ảo – Chỉ Vui, Không Lo Gì Cả') : ($('.tb-title') ? $('.tb-title').textContent + ' – ' + BRAND : BRAND);
  document.title = title;
}
function go(hash, opt = {}) {
  if (hash === routeNow() && !opt.replace) { render(true); return; }
  const d = (history.state && history.state.d) || 0;
  if (opt.replace) history.replaceState({ d }, '', hash);
  else history.pushState({ d: d + 1 }, '', hash);
  render();
}
function back() {
  if (history.state && history.state.d > 0) { isBack = true; history.back(); }
  else { history.replaceState({ d: 0 }, '', '#/'); isBack = true; render(); }
}
/* Bấm "Trang chủ" ở thanh dưới: quay hẳn về trang chủ (không chồng lịch sử) */
let navHome = false;
function goHome() {
  const d = (history.state && history.state.d) || 0;
  isBack = true;
  if (d > 0) {
    navHome = true;
    history.go(-d);
    setTimeout(() => { if (navHome) { navHome = false; history.replaceState({ d: 0 }, '', '#/'); isBack = true; render(); } }, 450);
  } else { history.replaceState({ d: 0 }, '', '#/'); render(); }
}
window.addEventListener('popstate', () => {
  if (navHome) { navHome = false; if (routeNow() !== '#/') history.replaceState({ d: 0 }, '', '#/'); }
  if (!history.state) history.replaceState({ d: 1 }, '', location.hash);
  if ($('#modal-root .mo')) closeModal(true);
  isBack = true;
  render();
});

/* ---------- Xử lý bấm nút ---------- */
function drawMiniQr() {
  const c = $('#qrMini');
  if (c && !c.dataset.done) { try { QR.draw(c, pageUrl(), 8); c.dataset.done = '1'; } catch (e) { /* bỏ qua */ } }
}
const ACT = {
  back: () => back(),
  'cel-next': () => closeModal(),
  'cel-go': (v) => { closeModal(true); go(v); },
  'shp-tab': (v) => { UI.shpTab = v; render(true); },
  'shp-own': (v) => { UI.shpOwn = v; render(true); },
  'shp-g': (v) => { UI.shpG = v; render(true); },
  'shp-open': (v) => openShipper(v),
  'flg-tab': (v) => { UI.flgTab = v; render(true); },
  'flg-own': (v) => { UI.flgOwn = v; render(true); },
  'flg-open': (v) => openFlag(v),
  'st-tab': (v) => { UI.stTab = v === 'o' ? 'o' : 'l'; UI.stMon = 0; render(true); },
  'st-mon': (v) => { UI.stMon = Math.min(0, UI.stMon + (Number(v) || 0)); render(true); },
  'mis-claim': (v) => claimMission(v),
  wipe: () => askWipe(),
  'wipe-yes': () => doWipe(),
  co: (v) => pickCo(v),
  lc: () => openLc(),
  nav: (v) => {
    if (!NAV_ROOTS.includes(v)) return;
    if ($('#modal-root .mo')) closeModal(true);
    const h = routeNow();
    if (v === h) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      if (v === '#/search') { const q = $('#q'); if (q) q.focus(); }
      return;
    }
    if (v === '#/') { goHome(); return; }
    if (NAV_ROOTS.includes(h) && h !== '#/') go(v, { replace: true }); else go(v);
  },
  sq: (v) => {
    UI.q = v || '';
    const q = $('#q'); if (q) q.value = UI.q;
    refreshGrid();
  },
  'close-modal': () => closeModal(),
  acc: (v, el) => {
    const box = el.closest('.acc');
    const open = !box.classList.contains('open');
    box.classList.toggle('open', open);
    el.setAttribute('aria-expanded', open);
    if (open) UI.open.add(v); else UI.open.delete(v);
    if (open && v === 'qr') drawMiniQr();
    if (open && v === 'font') FONTS.forEach(loadFont);
  },
  theme: (v) => { S.theme = v; save(); applyTheme(); setOn('theme', v); },
  font: (v) => { S.font = v; save(); applyFont(); setOn('font', v); },
  lang: (v) => {
    if (!LANGS.some((l) => l.k === v) || v === L()) return;
    S.lang = v; save(); applyLang(); render(true); syncSwData(); refreshLc();
    toast(t('Đã chuyển sang {n}', { n: langInfo().n }));
  },
  cur: (v) => {
    if (!CURS.some((c) => c.k === v)) return;
    S.cur = v; save(); render(true); refreshLc();
    toast(t('Đã đổi tiền tệ sang {n}', { n: curSub() }));
    refreshFx();
  },
  fs: (v) => { const n = Number(v); S.fontScale = n === 0 ? 0 : clamp(S.fontScale + n, -3, 5); save(); applyFs(); },
  sort: (v) => {
    S.sort = S.sort === v ? 'none' : v; save();
    setOn('sort', S.sort);
    if (curRoute === '#/' || curRoute === '#/search') refreshGrid(); else render(true);
    toast(t(S.sort === 'none' ? 'Đã bỏ sắp xếp' : S.sort === 'desc' ? 'Giá: Cao đến Thấp' : 'Giá: Thấp đến Cao'));
  },
  notif: async () => {
    await askNotif();
    if (Notification.permission === 'granted') { toast(t('Đã bật thông báo giao hàng')); ensurePush().then(pushPending); }
    else if (Notification.permission === 'denied') toast(t('Thông báo đang bị chặn trong cài đặt trình duyệt'), true);
  },
  share: () => sharePage(),
  qrfull: () => openQrFull(),
  random: () => openRandom(),
  'random-again': () => spin(),
  'random-view': () => { const id = UI.rndId; closeModal(); if (id) go('#/dish/' + id); },
  quickadd: (v, el) => {
    addToCart(Number(v), [], [], 1);
    flyToCart(el.closest('.card') ? el.closest('.card').querySelector('.card-img') : el);
    toast(t('Đã thêm {n} vào giỏ hàng', { n: dName(byId(v)) }));
  },
  opt: (v, el) => {
    const s = UI.sel, g = el.dataset.g, i = Number(v);
    if (!s || !g) return;
    if (i < 0) s[g] = [];
    else { const k = s[g].indexOf(i); if (k >= 0) s[g].splice(k, 1); else s[g].push(i); }
    refreshDetail();
  },
  qty: (v) => { const s = UI.sel; if (!s) return; s.qty = clamp(s.qty + Number(v), 1, 99); refreshDetail(); },
  thumb: (v) => { if (UI.sel) { UI.sel.view = Number(v); refreshDetail(); } },
  addcart: () => {
    const s = UI.sel; if (!s) return;
    addToCart(s.id, s.giavi, s.ankem, s.qty);
    flyToCart($('.g-main'));
    toast(t('Đã thêm {q} phần {n} vào giỏ hàng', { q: s.qty, n: dName(byId(s.id)) }));
  },
  buynow: () => {
    const s = UI.sel; if (!s) return;
    const line = { key: lineKey(s.id, s.giavi, s.ankem), id: s.id, giavi: [...s.giavi].sort((a, b) => a - b), ankem: [...s.ankem].sort((a, b) => a - b), qty: s.qty };
    S.checkout = { sid: uid(), source: 'now', items: [line], pay: 'cod' };
    save();
    go('#/checkout');
  },
  'c-check': (v) => { const l = S.cart.find((x) => x.key === v); if (l) { l.checked = !l.checked; save(); render(true); } },
  'c-all': () => { const all = S.cart.every((l) => l.checked); S.cart.forEach((l) => { l.checked = !all; }); save(); render(true); },
  'c-qty': (v, el) => {
    const l = S.cart.find((x) => x.key === el.dataset.k); if (!l) return;
    const n = l.qty + Number(v);
    if (n < 1) { ACT['c-del'](l.key); return; }
    l.qty = clamp(n, 1, 99); save(); updateBadges(); render(true);
  },
  'c-del': (v) => {
    const l = S.cart.find((x) => x.key === v); if (!l) return;
    alertBox(t('Xóa món khỏi giỏ hàng?'), esc(dName(byId(l.id))), `<button class="btn btn-soft" data-act="close-modal">${t('Hủy')}</button><button class="btn btn-red" data-act="c-del-ok" data-v="${esc(v)}">${t('Xóa')}</button>`);
  },
  'c-del-ok': (v) => { S.cart = S.cart.filter((x) => x.key !== v); save(); closeModal(); updateBadges(); render(true); toast(t('Đã xóa món khỏi giỏ hàng')); },
  'c-buy': () => {
    const sel = S.cart.filter((l) => l.checked);
    if (!sel.length) { alertBox(t('Bạn vẫn chưa chọn món ăn nào để mua'), t('Nhấn vào ô vuông bên cạnh món, hoặc chọn “Tất cả”.')); return; }
    S.checkout = { sid: uid(), source: 'cart', items: clone(sel), pay: 'cod' };
    save();
    go('#/checkout');
  },
  pay: (v) => { if (S.checkout) { S.checkout.pay = v; save(); setOn('pay', v); } },
  place: () => placeOrder(),
  tab: (v) => { S.ordersTab = v; save(); render(true); },
  'draft-del': (v) => { S.drafts = S.drafts.filter((d) => d.id !== v); save(); render(true); toast(t('Đã xóa đơn nháp')); },
  'draft-go': (v) => {
    const d = S.drafts.find((x) => x.id === v); if (!d) return;
    S.checkout = { sid: d.id, source: d.source === 'cart' ? 'cart' : 'draft', items: clone(d.items), pay: d.pay || 'cod' };
    save(); go('#/checkout');
  },
  'r-clear': () => alertBox(t('Xóa toàn bộ lịch sử xem?'), t('Danh sách “Xem gần đây” sẽ trống.'), `<button class="btn btn-soft" data-act="close-modal">${t('Hủy')}</button><button class="btn btn-red" data-act="r-clear-ok">${t('Xóa')}</button>`),
  'r-clear-ok': () => { S.recent = []; save(); closeModal(); render(true); toast(t('Đã xóa lịch sử xem')); },
  'o-code': async (v) => toast((await copyText(v)) ? t('Đã sao chép mã đơn #{c}', { c: v }) : t('Không sao chép được')),
  'o-copy': async (v) => { const o = S.orders.find((x) => x.code === v); if (o) toast((await copyText(orderText(o))) ? t('Đã sao chép đơn hàng') : t('Không sao chép được')); },
  'o-share': (v) => { const o = S.orders.find((x) => x.code === v); if (o) shareOrder(o); },
  'o-again': (v) => {
    const o = S.orders.find((x) => x.code === v); if (!o) return;
    const items = [];
    o.items.forEach((it) => { if (byId(it.id)) { const gv = Array.isArray(it.gv) ? it.gv.slice() : [], ak = Array.isArray(it.ak) ? it.ak.slice() : []; items.push({ key: lineKey(it.id, gv, ak) + '#' + items.length, id: it.id, giavi: gv, ankem: ak, qty: it.qty }); } });
    if (!items.length) return;
    S.checkout = { sid: uid(), source: 'again', items, pay: o.pay || 'cod' };
    save(); go('#/checkout');
  }
};
ACT.install = () => doInstall();
ACT['inst-help'] = () => openInstallHelp();
ACT['inst-hide'] = () => { S.instHide = now(); save(); const s = $('#instSlot'); if (s) s.innerHTML = ''; };
/* Khung nổi theo dõi đơn (parts/jo.js) */
ACT['op-go'] = (v) => go('#/order/' + v);
ACT['op-x'] = () => {
  /* Ẩn mọi đơn đang giao hiện tại; đơn mới đặt sau sẽ hiện lại */
  S.pillHide = activeOrders().map((o) => o.code); save();
  pillKey = ''; document.body.classList.remove('has-pill');
  pillAway($('#oPill'));
  toast(t('Đã ẩn – xem lại trong mục Đơn hàng'));
};
ACT['doc-jump'] = (v) => docJump(v);
ACT['doc-top'] = () => window.scrollTo({ top: 0, behavior: mqIs('(prefers-reduced-motion: reduce)') ? 'auto' : 'smooth' });
ACT.copylink = async () => { const ok = await copyText(pageUrl()); toast(ok ? t('Đã sao chép link trang') : t('Không sao chép được'), !ok); };

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act],[data-go]');
  if (!el || el.disabled) return;
  const a = el.dataset.act;
  if (!a && el.dataset.go) { e.preventDefault(); if ($('#modal-root .mo')) closeModal(true); go(el.dataset.go); return; }
  const fn = ACT[a];
  if (fn) { e.preventDefault(); fn(el.dataset.v, el, e); }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && $('#modal-root .mo')) { closeModal(); return; }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role="link"][data-go]')) { e.preventDefault(); e.target.click(); }
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'q') { UI.q = e.target.value; refreshGrid(); }
});
document.addEventListener('submit', (e) => {
  if (e.target.id === 'searchForm') {
    e.preventDefault();
    const q = $('#q'); if (q) { UI.q = q.value; q.blur(); }
    refreshGrid();
    const m = $('#menu'); if (m) window.scrollTo({ top: m.getBoundingClientRect().top + window.scrollY - 140, behavior: 'smooth' });
  }
});

/* ---------- Đồng hồ chung: thời gian, đơn hàng, thông báo ---------- */
function checkOrders() {
  let changed = false;
  S.orders.forEach((o) => {
    if (!o.notified && stageOf(o) === 3) {
      o.notified = true; changed = true;
      const late = now() - (o.created + o.t3) > 20000;
      /* Nếu Service Worker đã báo đúng giờ (lúc bạn thoát trình duyệt) thì không báo lại */
      markNotified(o.code).then((isNew) => {
        if (isNew && (!late || document.visibilityState === 'hidden')) notify(notifTitle(), orderNotifOpts(o));
      });
      if (curRoute === '#/order/' + o.code) confetti();
      else toast(t('Đơn #{c} đã giao thành công!', { c: o.code }));
    }
  });
  if (changed) { save(); updateBadges(); syncSwData(); }
  gCheckOrders();
}
function pushPending() {
  activeOrders().filter((o) => !o.pushed && o.created + o.t3 - now() > 8000).forEach((o) => schedulePush(o));
}
function tick() {
  gDaily();
  refreshPill();
  $$('[data-ago]').forEach((el) => { el.textContent = ago(Number(el.dataset.ago)); });
  checkOrders();
  const r = curRoute || '';
  if (r.startsWith('#/order/')) {
    const o = S.orders.find((x) => x.code === r.slice(8));
    if (o) {
      const st = stageOf(o);
      if (st !== UI.trackStage) render(true);
      else {
        const cd = $('#trkCd'); if (cd) cd.textContent = mmss(o.created + o.t3 - now());
        const ch = $('#mapChip'); if (ch) ch.textContent = mapChipText(o);
      }
    }
  } else if (r === '#/orders') {
    let need = false;
    $$('[data-cd]').forEach((el) => {
      const o = S.orders.find((x) => x.code === el.dataset.cd);
      if (!o) return;
      if (stageOf(o) === 3) need = true;
      el.textContent = mmss(o.created + o.t3 - now());
    });
    $$('[data-stl]').forEach((el) => {
      const o = S.orders.find((x) => x.code === el.dataset.stl);
      if (!o) return;
      const st = stageOf(o);
      const html = `${ic(STAGES[st].icon)} ${t(STAGES[st].t)}`;
      if (el.dataset.st !== String(st)) { el.dataset.st = st; el.innerHTML = html; el.classList.toggle('done', st === 3); }
    });
    if (need && S.ordersTab === 'coming') render(true);
  }
}

/* ---------- Khởi động ---------- */
function onlyCountChanged(a, b) {
  try {
    const x = JSON.parse(a || 'null'), y = JSON.parse(b);
    if (!x || !y || x.lastCount === y.lastCount || !isFinite(y.lastCount)) return null;
    const n = y.lastCount; x.lastCount = y.lastCount = 0;
    return JSON.stringify(x) === JSON.stringify(y) ? n : null;
  } catch (e) { return null; }
}
function netChange() {
  const n = $('#netState');
  if (n) n.innerHTML = netHtml();
  if (navigator.onLine) { toast(t('Đã có mạng trở lại')); visitNow(); refreshFx(); }
  else { visitState = 'off'; showCount(S.lastCount); toast(t('Đang ngoại tuyến – mọi chức năng vẫn chạy bình thường'), true); }
}
function init() {
  applyLang(); applyTheme(); applyFont(); applyFs();
  if (mq) {
    const f = () => { if (S.theme === 'system') { applyTheme(); } };
    if (mq.addEventListener) mq.addEventListener('change', f); else if (mq.addListener) mq.addListener(f);
  }
  history.replaceState({ d: 0 }, '', routeNow());
  if (migrateFlags()) save();
  gCheckOrders();
  gDaily();
  initInstall();
  render();
  setInterval(tick, 1000);
  startVisits();
  refreshFx();
  /* Đã đăng nhập Google: tải bản mới từ máy khác rồi sao lưu thay đổi khi ngoại tuyến */
  window.addEventListener('online', netChange);
  window.addEventListener('offline', netChange);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { tick(); visitNow(); } });
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY || !e.newValue) return;
    /* Tab khác chỉ đổi số lượt truy cập → cập nhật con số, không vẽ lại cả trang */
    const only = onlyCountChanged(e.oldValue, e.newValue);
    if (only != null) { S.lastCount = only; showCount(only); return; }
    S = loadState(); applyLang(); applyTheme(); applyFont(); applyFs(); render(true); updateBadges();
  });

  /* Tự hỏi quyền thông báo (ngay khi mở và ở lần chạm đầu tiên) */
  askNotif();
  const first = () => { if (!notifAsked) { notifAsked = true; askNotif(); } };
  document.addEventListener('pointerdown', first, { once: true, capture: true });

  /* Chế độ offline: đăng ký Service Worker (chính file script.js) */
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('script.js').then((r) => { try { r.update(); } catch (e) { /* bỏ qua */ } return navigator.serviceWorker.ready; }).then((reg) => {
      const urls = MENU.map((d) => d.img);
      const sw = reg.active || navigator.serviceWorker.controller;
      if (sw) sw.postMessage({ type: 'precache', urls });
      syncSwData();
      if ('Notification' in window && Notification.permission === 'granted') ensurePush().then(pushPending).catch(() => {});
    }).catch(() => { /* bỏ qua */ });
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
}
init();

})();
}
