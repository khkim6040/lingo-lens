/*
 * 글자는 같고 읽기가 갈리는 일본어 단어: 金(かね/きん), 角(かど/つの/かく), 後(あと/のち/ご).
 * kuromoji의 사전(IPADIC)은 홀로 쓰인 金을 사람 이름 きむ로, 土를 요일 ど로 읽는다.
 * background.js가 read()로 덮어쓴다. 이웃한 말로 가릴 수 있을 때만 바꾸고, 가릴 수 없으면 사전 그대로 둔다.
 *
 * 다른 명사에 붙은 글자는 건드리지 않는다: 土曜日·税金·三角은 한 형태소로, 5年後·日本語版은 접미사로 사전에 맞게 있다.
 * 읽기의 근거: 문화청 상용한자표의 음훈. 여기 없는 蓮·茸 등은 사전에서 홀로 쓸 때의 표제 읽기.
 */
(() => {
  const LL = (globalThis.LL ??= {});

  /** 홀로 쓰이면 늘 이렇게 읽는 명사. 사전에는 이름(毛 もう, 章 あきら)이나 드문 읽기(獣 しし)로 있거나 읽기가 없다(鋏) */
  const ALONE = {
    土: 'つち', 毛: 'け', 端: 'はし', 幸: 'さち', 琴: 'こと', 章: 'しょう', 語: 'ご', 版: 'はん', 的: 'まと', 房: 'ふさ',
    民: 'たみ', 殿: 'との', 姑: 'しゅうとめ', 獣: 'けもの', 柵: 'さく', 碑: 'ひ', 梁: 'はり', 蓮: 'はす', 茸: 'きのこ',
    鋏: 'はさみ', 雉: 'きじ', 靄: 'もや', 鬱: 'うつ', 圧: 'あつ',
  };

  // ── 이웃한 말 ─────────────────────────────────────────
  const surface = (t) => t?.surface_form ?? '';
  const isWord = (t) => /[\p{L}\p{N}]/u.test(surface(t));
  const isNoun = (t) => isWord(t) && (t.pos === '名詞' || t.pos === '接頭詞');
  const baseOf = (t) => (t.basic_form && t.basic_form !== '*' ? t.basic_form : t.surface_form);

  /** 앞뒤에 다른 명사가 붙지 않았는지. 今日土を…의 今日처럼 부사로 쓰인 때는 붙은 것이 아니다 */
  const isAlone = (tokens, i) => {
    const prev = tokens[i - 1];
    if (/^[」』）)〉》】]$/.test(surface(prev))) return false; // 「…」版
    return !(isNoun(prev) && prev.pos_detail_1 !== '副詞可能') && !isNoun(tokens[i + 1]);
  };

  /** 바로 뒤의 조사 */
  const particle = (tokens, i) => (tokens[i + 1]?.pos === '助詞' ? surface(tokens[i + 1]) : '');

  /** 같은 절에서 뒤에 오는 말들의 사전형. 가까운 것부터 네 개까지, 조사는 뺀다 */
  function ahead(tokens, i) {
    const out = [];
    for (let j = i + 1; isWord(tokens[j]) && out.length < 4; j++) if (tokens[j].pos !== '助詞') out.push(baseOf(tokens[j]));
    return out;
  }

  /** 'A의 i'에서 A */
  const owner = (tokens, i) => (surface(tokens[i - 1]) === 'の' ? surface(tokens[i - 2]) : '');

  /** 같은 절에서 용언 i의 주어. 목적어(を)가 먼저 나오면 없다고 본다 */
  function subject(tokens, i) {
    for (let j = i - 1; j > 0 && j >= i - 5 && isWord(tokens[j]); j--) {
      if (tokens[j].pos !== '助詞') continue;
      if (surface(tokens[j]) === 'を') return '';
      if (/^[がはもの]$/.test(surface(tokens[j]))) return surface(tokens[j - 1]);
    }
    return '';
  }

  // ── 요일: 3日(金), 土・日, 月〜金, 金、土は ──────────────
  const WEEK = '月火水木金土日';
  const WEEKDAYS = ['げつ', 'か', 'すい', 'もく', 'きん', 'ど', 'にち'];

  function weekday(tokens, i) {
    const dayOf = (t) => (surface(t).length === 1 ? WEEK.indexOf(surface(t)) : -1);
    const day = dayOf(tokens[i]);
    if (day < 0) return undefined;
    if (/[（(]$/.test(surface(tokens[i - 1])) && (/^[）)]/.test(surface(tokens[i + 1])) || surface(tokens[i + 2]) === '祝')) return WEEKDAYS[day];
    const step = (from, dir) => {
      const sep = surface(tokens[from + dir]);
      const next = dayOf(tokens[from + dir * 2]);
      return /^[・･、,/／〜～~－-]$/.test(sep) && next >= 0 && (next - dayOf(tokens[from])) * dir > 0 ? from + dir * 2 : null;
    };
    let first = i;
    let last = i;
    for (let j; (j = step(first, -1)) !== null; ) first = j;
    for (let j; (j = step(last, 1)) !== null; ) last = j;
    if (first === last) return undefined;
    // 水、土、空気처럼 요일이 아닌 말로 이어지면 요일을 늘어놓은 것이 아니다
    const listed = [[first, -1], [last, 1]].some(
      ([at, dir]) => /^[・･、,/／]$/.test(surface(tokens[at + dir])) && !/^(祝|祝日|祭日|休日)$/.test(surface(tokens[at + dir * 2])),
    );
    return listed ? undefined : WEEKDAYS[day];
  }

  // ── 단어마다 가리는 법. 가릴 수 없으면 undefined ─────────
  const isPerson = (t) => t?.pos_detail_2 === '人名'; // 이름이나 さん·氏
  const GOLD_TAIL =
    /^(価格|相場|市場|市況|先物|現物|地金|延べ棒|投資|製品|需要|供給|取引|含有|採掘|生産|輸入|輸出|保有|準備|鉱山|鉱脈|鉱床|本位|細工|装飾|買い取り|買取|純度|連動|積立|ETF|ネックレス|ペンダント|指輪|時計)$/;
  const METAL = /^(銀|銅|鉄|白金|プラチナ|ダイヤ|ダイヤモンド|宝石|原油|赤|白|黒|青|緑|紫)$/; // 赤と金은 색
  const MONEY_TAIL = /^(目当て|目的|絡み|がらみ|勘定|集め|次第|なし|無し)$/;
  const MONEY_OF = /^(話|ため|為|問題|力|心配|無駄|使い方|使い道|流れ|余裕|管理|工面|無心|やり取り|やりとり|貸し借り|切れ目|亡者|苦労|悩み|計算|動き|支払い|用意|トラブル|誘惑|こと|事|ない|無い|ある|なる|かかる|要る|いる)$/;
  // 조사마다 '금'이라고 볼 말. 金を作る(돈을 마련하다)와 金で作る(금으로 만들다)처럼 조사에 따라 뜻이 갈린다
  const GOLD = {
    を: /^(買う|売る|採掘|掘る|採る|含む|溶かす|輸入|輸出|保有|売買|精製|抽出|塗る|貼る|獲得)$/,
    で: /^(作る|つくる|できる|出来る|飾る|塗る|覆う|縁取る)$/,
    に: /^(投資|輝く|光る)$/,
    が: /^(上昇|下落|高騰|急騰|急落|値上がり|値下がり|採れる|輝く|光る|溶ける)$/,
    は: /^(上昇|下落|高騰|急騰|急落|値上がり|値下がり|採れる|輝く|光る|溶ける|貴金属|元素|金属|資産)$/,
  };
  const HORNED = /^(鹿|シカ|牛|羊|山羊|ヤギ|鬼|サイ|竜|龍|ドラゴン|トナカイ|カブトムシ|ユニコーン|動物)$/;
  const RICE = /^(炊く|炊ける|研ぐ|とぐ|食べる|蒸す|おいしい|美味しい|うまい|まずい|足りる|不足|取れる|とれる|穫れる|実る|育つ|余る|値上がり|値下がり|高騰|高い|安い|売り切れる)$/;
  const RICE_OF = /^(価格|値段|収穫|品種|銘柄|味|粒|在庫|備蓄|袋|産地|とぎ汁|ご飯|粉|需要|供給|卸売|流通|炊き方|研ぎ方|高騰|値上がり)$/;
  const HANDLED = /^(傘|日傘|ほうき|箒|包丁|ナイフ|斧|鍬|鎌|ひしゃく|フライパン|スプーン|フォーク|ブラシ|ハンマー|金槌|槍|うちわ|鍋)$/;
  const FOOD = /(カレー|キムチ|ラーメン|スープ|ソース|味|鍋|麺|料理|食べ物|唐辛子|とうがらし|トウガラシ|胡椒|わさび|ワサビ|からし|スパイス|菓子|スナック|チゲ|トッポギ|トッポッキ|タレ|味噌|汁|肉|チキン|大根|麻婆豆腐)$/;
  const OPENS = /^(穴|鍵|カギ|ふた|蓋|幕|お?店)$/; // 자동사로는 늘 あく
  const DOORS = /^(ドア|扉|戸|窓|門|口|目|シャッター|玄関|引き出し|カーテン|お?店)$/; // 開く는 ひらく도 맞고, 開いている만 あく로 굳었다

  const RULES = {
    金(tokens, i) {
      const next = tokens[i + 1];
      if (GOLD_TAIL.test(surface(next))) return 'きん'; // 金価格
      if (MONEY_TAIL.test(surface(next))) return 'かね'; // 金目当て
      // 조사 없이 다른 말이 이어지면 성씨일 때가 많다. 金委員長은 사전대로 두고(きむ), 金|与|正|氏처럼 이름이 잘못 나뉜 것은 뒤에서 찾는다
      if (isWord(next) && !/^(助詞|助動詞|副詞)$/.test(next.pos)) {
        for (let j = i + 1; isWord(tokens[j]) && tokens[j].pos !== '助詞'; j++) if (isPerson(tokens[j])) return 'きむ';
        return undefined;
      }
      if (!isAlone(tokens, i)) return undefined; // 補助+金
      const beside = [-1, 1].flatMap((d) => (/^[とやか・、]$/.test(surface(tokens[i + d])) && tokens[i + d * 2]) || []);
      if (beside.some((t) => METAL.test(surface(t))) || (surface(tokens[i - 1]) === 'は' && surface(tokens[i - 2]) === '沈黙')) return 'きん';
      if (beside.some(isPerson)) return 'きむ'; // 朴、金、李
      const words = ahead(tokens, i);
      const after = particle(tokens, i);
      if (after === 'の') return MONEY_OF.test(words[0]) ? 'かね' : 'きん'; // 金の話, 金の指輪
      return words.some((w) => GOLD[after]?.test(w)) ? 'きん' : 'かね';
    },
    米(tokens, i) {
      if (!isAlone(tokens, i)) return undefined;
      const words = ahead(tokens, i);
      const rice = particle(tokens, i) === 'の' ? RICE_OF.test(words[0]) : words.some((w) => RICE.test(w));
      return rice ? 'こめ' : undefined; // 米が発表した는 べい
    },
    日(tokens, i) {
      const listed = [tokens[i - 1], tokens[i + 1]].some((t) => /^[・、/／]$/.test(surface(t))); // 日・米・韓
      const daily = surface(tokens[i + 1]) === 'ごと' && !isNoun(tokens[i - 1]); // 日ごとに
      return daily || (isAlone(tokens, i) && !listed) ? 'ひ' : undefined;
    },
    後(tokens, i) {
      if (!isAlone(tokens, i) || isNoun(tokens[i - 1])) return undefined; // 5年後
      const attached = tokens[i - 1] && isWord(tokens[i - 1]); // 食事の後, 食べた後
      return !attached && /^[にの]$/.test(particle(tokens, i)) ? 'のち' : 'あと'; // 後に大統領となる
    },
    間(tokens, i) {
      const prev = tokens[i - 1];
      return surface(prev).endsWith('の') || // 5|分の|間처럼 分の가 한 형태소일 때도 있다
        /^(動詞|形容詞|助動詞|連体詞)$/.test(prev?.pos) ? 'あいだ' : undefined; // 間を置く는 ま
    },
    角(tokens, i) {
      if (!isAlone(tokens, i)) return undefined;
      const of = owner(tokens, i);
      const words = ahead(tokens, i);
      if (/(度|角形)$/.test(of) || /^(大きさ|和|二等分線)$/.test(words[0])) return undefined; // 90度の角
      return HORNED.test(of) || words.includes('生える') ? 'つの' : 'かど';
    },
    表(tokens, i) {
      if (!isAlone(tokens, i)) return undefined;
      const words = ahead(tokens, i);
      const after = particle(tokens, i);
      const outside =
        [-1, 1].some((d) => /^[ともや・]$/.test(surface(tokens[i + d])) && surface(tokens[i + d * 2]) === '裏') ||
        /^へ/.test(after) ||
        (after === 'に' && words.some((w) => /^(出る|出す|立つ|向く|向ける|回る|飛び出す)$/.test(w))) ||
        (after === 'で' && words.some((w) => /^(待つ|遊ぶ)$/.test(w))) ||
        (after === 'の' && /^(顔|道|面|入口|入り口|玄関|世界|門)$/.test(words[0])) ||
        (after === 'の' && words[0] === '通り' && /^[をでへ]$/.test(surface(tokens[i + 3]))); // 表の通りです는 '표대로'
      return outside ? 'おもて' : undefined;
    },
    柄(tokens, i) {
      if (!isAlone(tokens, i)) return undefined;
      const of = owner(tokens, i);
      const words = ahead(tokens, i);
      if (/^(刀|剣|太刀|短剣)$/.test(of)) return 'つか';
      const handle = HANDLED.test(of) || words.some((w) => /^(握る|つかむ|掴む)$/.test(w)) || (particle(tokens, i) === 'の' && /^(長い|短い)$/.test(words[0]));
      return handle ? 'え' : 'がら';
    },
    罰(tokens, i) {
      if (!isAlone(tokens, i)) return undefined;
      return ahead(tokens, i).some((w) => /^(当たる|当る|あたる)$/.test(w)) ? 'ばち' : 'ばつ';
    },
  };

  // 용언은 활용형이 있어 어간의 읽기만 바꾼다
  const STEMS = {
    開く(tokens, i) {
      const next = surface(tokens[i + 1]);
      if (surface(tokens[i]) === '開か' && next === 'れ') return undefined; // 会議が開かれる
      const what = subject(tokens, i);
      const lasting = next === 'てる' || (next === 'て' && /^いる$/.test(baseOf(tokens[i + 2] ?? { surface_form: '' })));
      let j = i + 1;
      while (/^(て|いる|い|た|てる|てい)$/.test(surface(tokens[j]))) j++;
      const modifies = j > i + 1 && !what && DOORS.test(surface(tokens[j])) && surface(tokens[i - 1]) !== 'を'; // 開いた窓
      return OPENS.test(what) || (lasting && DOORS.test(what)) || modifies ? ['ひら', 'あ'] : undefined;
    },
    空く: (tokens, i) => (/^(お腹|おなか|腹)$/.test(subject(tokens, i)) ? ['あ', 'す'] : undefined),
    辛い(tokens, i) {
      const next = tokens[i + 1];
      const thing = /^(もの|物)$/.test(surface(next)) && /^[がをは]$/.test(surface(tokens[i + 2])); // 辛いものが好き
      return thing || FOOD.test(surface(next)) || FOOD.test(subject(tokens, i)) ? ['つら', 'から'] : undefined;
    },
  };

  /**
   * 문장을 나눈 형태소들 가운데 i번째의 읽기(히라가나). 사전 읽기를 그대로 두면 되는 말이면 undefined
   * @param {{surface_form: string, basic_form: string, pos: string, pos_detail_1: string, pos_detail_2: string}[]} tokens
   * @param {string} dictionary 사전의 읽기
   */
  function read(tokens, i, dictionary) {
    const day = weekday(tokens, i);
    if (day) return day;
    const word = surface(tokens[i]);
    if (Object.hasOwn(RULES, word)) return RULES[word](tokens, i);
    if (Object.hasOwn(ALONE, word)) return isAlone(tokens, i) ? ALONE[word] : undefined;
    const base = tokens[i].basic_form;
    const stem = Object.hasOwn(STEMS, base) && STEMS[base](tokens, i);
    return stem && dictionary.startsWith(stem[0]) ? stem[1] + dictionary.slice(stem[0].length) : undefined;
  }

  LL.jaHomographs = { read };
})();
