export interface ExtractedWord {
  text: string;
  isPhrase: boolean;
  /** 图片中该单词旁边已有的中译（优先于词典翻译） */
  translation?: string;
}

const stopWords = new Set([
  'a', 'an', 'the', 'of', 'to', 'in', 'for', 'on', 'with', 'at', 'by', 'from', 'as', 'into', 'through', 'during', 'before', 'after', 'above', 'below', 'between', 'under', 'again', 'further', 'then', 'once', 'here', 'there', 'when', 'where', 'why', 'how', 'all', 'each', 'few', 'more', 'most', 'other', 'some', 'such', 'no', 'nor', 'not', 'only', 'own', 'same', 'so', 'than', 'too', 'very', 'just', 'and', 'but', 'if', 'or', 'because', 'until', 'while', 'this', 'that', 'these', 'those', 'what', 'which', 'who', 'whom', 'its', 'their', 'my', 'your', 'his', 'her', 'our', 'we', 'you', 'they', 'i', 'he', 'she', 'it', 'me', 'him', 'us', 'them', 'sb', 'sth', 'pl'
]);

const phraseStopWords = new Set([
  ...stopWords, 'up', 'out', 'off', 'over', 'down', 'away', 'back', 'about', 'against', 'around', 'behind', 'beside', 'beyond', 'inside', 'outside', 'toward', 'within', 'without'
]);

// 中译允许以左括号开头（如「（名词）苹果」），否则左括号会丢失、只剩右括号
const CHINESE_MEANING_RE = /[（(]?[一-龥][一-龥\s，。；、：""''（）()·…—\-]*/g;
// 表头标题（「单元 3」「Unit 1」「练习」），但不能误伤「练习本」这类正常释义
const HEADER_WORDS_RE =
  /^(单词|英语|词汇|课文|练习|单元|姓名|班级|unit|lesson)\s*[\d一二三四五六七八九十]*$/i;
// 纯词性/语法标注，本身不是释义（如「（名词）」「(pl.)」「（美）」「（复数）」）
const MEANING_LABEL_PATTERN =
  "(?:n|v|vt|vi|adj|adv|prep|pron|conj|num|art|int|aux|abbr|pl|名词|动词|形容词|副词|介词|代词|连词|数词|冠词|感叹词|缩写|复数|单数|可数|不可数|及物|不及物|口语|书面语|非正式|正式|英|美)";
const MEANING_LABEL_RE = new RegExp(
  `^[（(]\\s*${MEANING_LABEL_PATTERN}\\s*\\.?\\s*[）)]$`,
  "i"
);
// 释义中间混入的标注，如「孩子们（复数）」→「孩子们」
const MEANING_LABEL_INLINE_RE = new RegExp(
  `[（(]\\s*${MEANING_LABEL_PATTERN}\\s*\\.?\\s*[）)]`,
  "gi"
);
// 括号里带英文的通常是词形/语法说明（(swim的过去式)、(pl.)），不进入中译；
// 纯中文括号（(外)祖父、（水果））属于释义的一部分
const RULE_PAREN_RE = /[（(][^）)]*[A-Za-z][^）)]*[）)]/g;

/** 常见不规则复数（单数 → 复数） */
const IRREGULAR_PLURALS: Record<string, string> = {
  child: "children",
  man: "men",
  woman: "women",
  person: "people",
  mouse: "mice",
  goose: "geese",
  foot: "feet",
  tooth: "teeth",
  ox: "oxen",
  die: "dice",
  louse: "lice",
  analysis: "analyses",
  crisis: "crises",
  phenomenon: "phenomena",
  criterion: "criteria",
  bacterium: "bacteria",
  medium: "media",
  datum: "data",
  index: "indices",
  matrix: "matrices",
  appendix: "appendices",
  vertex: "vertices",
};

/**
 * a、b 是否为同一单词的屈折形式（主要是单复数），大小写不敏感。
 * OCR 把单数和复数排在一起时（如 apple apples），不应拼成一个词组。
 */
function isInflectionPair(a: string, b: string): boolean {
  const x = a.toLowerCase();
  const y = b.toLowerCase();
  if (x === y) return true;
  const [base, inflected] = x.length <= y.length ? [x, y] : [y, x];
  if (IRREGULAR_PLURALS[base] === inflected) return true;
  if (inflected === `${base}s` || inflected === `${base}es`) return true;
  if (/[^aeiou]y$/.test(base) && inflected === `${base.slice(0, -1)}ies`) return true;
  if (base.endsWith("fe") && inflected === `${base.slice(0, -2)}ves`) return true;
  if (base.endsWith("f") && inflected === `${base.slice(0, -1)}ves`) return true;
  return false;
}

/**
 * 一组词中是否存在单复数等屈折关系。
 * - 相邻词：重复或屈折（apple apples、any any）都不应组成词组；
 * - 非相邻词：只查严格单复数（兼容 apple (pl.) apples 这类标注），
 *   且排除相同的虚词，避免误伤 as soon as possible 里的重复 as。
 */
function hasInflectionPair(tokens: string[]): boolean {
  for (let i = 0; i < tokens.length - 1; i += 1) {
    if (isInflectionPair(tokens[i], tokens[i + 1])) return true;
  }
  for (let i = 0; i < tokens.length; i += 1) {
    for (let j = i + 2; j < tokens.length; j += 1) {
      const x = tokens[i].toLowerCase();
      const y = tokens[j].toLowerCase();
      if (x !== y && isInflectionPair(x, y)) return true;
    }
  }
  return false;
}

/** 删除落单的括号，保留成对的括号说明（（名词）、（美）） */
function balanceBrackets(text: string): string {
  let dropped = "";
  let depth = 0;
  for (const ch of text) {
    if (ch === "（" || ch === "(") {
      depth += 1;
      dropped += ch;
    } else if (ch === "）" || ch === ")") {
      if (depth > 0) {
        depth -= 1;
        dropped += ch;
      }
    } else {
      dropped += ch;
    }
  }

  let result = "";
  depth = 0;
  for (let i = dropped.length - 1; i >= 0; i -= 1) {
    const ch = dropped[i];
    if (ch === "）" || ch === ")") {
      depth += 1;
      result = ch + result;
    } else if (ch === "（" || ch === "(") {
      if (depth > 0) {
        depth -= 1;
        result = ch + result;
      }
    } else {
      result = ch + result;
    }
  }
  return result;
}

/** 从一段 OCR 文本中取出图片里已有的中文释义 */
function extractChineseMeaning(text: string): string {
  // 先去掉含英文的语法说明括号，避免 "swam(swim的过去式)游泳" 提取成「的过去式游」
  const matches = text.replace(RULE_PAREN_RE, " ").match(CHINESE_MEANING_RE);
  if (!matches) return "";

  const meaning = balanceBrackets(matches.join(""))
    .replace(/\s+/g, "")
    .replace(MEANING_LABEL_INLINE_RE, "")
    .replace(/[，。；、：·…—\-]+$/g, "")
    .trim();

  if (!meaning || meaning.length > 24) return "";
  // 整段都在括号里时：只有词性标注（（名词）/(pl.)）丢弃；
  // 真正的释义（（照顾））保留，并去掉外层括号
  if (!/[一-龥]/.test(meaning.replace(/[（(][^）)]*[）)]/g, ""))) {
    if (MEANING_LABEL_RE.test(meaning)) return "";
    const wrapped = meaning.match(/^[（(]([^（()）]*)[）)]$/);
    if (wrapped) return wrapped[1].trim();
  }
  // 表头/标题类中文不应被当成单词释义
  if (HEADER_WORDS_RE.test(meaning)) return "";
  return meaning;
}

export function extractEnglishWords(texts: string[]): ExtractedWord[] {
  const words: ExtractedWord[] = [];
  const seen = new Map<string, ExtractedWord>();
  // 已收录的词条，用于识别「(复数)/(单数)」标注行对应的已有词形
  const savedWords = new Set<string>();
  let lastEnglishPhrase = "";

  const save = (word: string, isPhrase: boolean, translation?: string) => {
    // 大小写敏感：China（中国）与 china（瓷器）是不同词条，保留原文拼写
    const key = word;
    savedWords.add(key);
    const existing = seen.get(key);
    if (!existing) {
      const item: ExtractedWord = { text: word, isPhrase };
      if (translation) item.translation = translation;
      seen.set(key, item);
      words.push(item);
      return;
    }
    if (translation && !existing.translation) {
      existing.translation = translation;
    }
  };

  const tokenize = (segment: string): string[] =>
    segment
      .split(/\s+/)
      .map((token) => token.replace(/^[^a-zA-Z]+|[^a-zA-Z]+$/g, ""))
      .filter((token) => token && /^[a-zA-Z'-]+$/.test(token));

  // OCR 里的词性/人称标注（pl.、sb.、sth.）不是真实词，不能进入词组
  const labelTokens = new Set(["pl", "sb", "sth"]);

  // 词组成分：普通词至少 2 个字母；a / i 作为虚词可以参与固定搭配（a lot of）。
  const usableInPhrase = (token: string) => {
    const lower = token.toLowerCase();
    if (labelTokens.has(lower)) return false;
    return token.length >= 2 || lower === "a" || lower === "i";
  };

  // 并列连词与人称/物主代词是词组边界：
  // look up and look forward to 不能拼成跨连词的假词组，We look up to 里的 We 也不属于短语
  const conjunctionTokens = new Set([
    "and", "or", "but",
    "we", "you", "they", "he", "she", "i",
    "me", "him", "us", "them",
    "my", "your", "his", "her", "our", "their", "its",
  ]);

  for (const text of texts) {
    const trimmedText = text.trim();
    if (!trimmedText) continue;

    const segments = trimmedText.split(/[\r\n]+/);

    for (const segment of segments) {
      const trimmed = segment.trim();
      if (!trimmed) continue;

      const meaning = extractChineseMeaning(trimmed);
      // 先去掉 /.../ 音标，避免音标里的字母被误认为单词
      const withoutPhonetic = trimmed.replace(/[/\[][^/\]]*[/\]]/g, " ");
      // 括号里通常是词性/缩写/补充说明（(n.)、(pl.)、(Apr.)、（水果）），
      // 不能让其中的英文参与单词与词组提取，否则会混出 apple n 之类的假词条
      const withoutBrackets = withoutPhonetic.replace(/[（(][^）)]*[）)]/g, " ");
      // T恤衫、X光 里的单个大写字母属于中文释义，不是英文单词，
      // 否则会拆出单字母 token，导致该行的中译无法绑定（T-shirt T恤衫）
      const withoutChineseAdjacentLetter = withoutBrackets.replace(
        /(^|[^A-Za-z])([A-Za-z])(?=[一-龥])/g,
        "$1 "
      );
      const cleanSegment = withoutChineseAdjacentLetter
        .replace(/[^a-zA-Z\s'-]/g, " ")
        .trim();

      // 纯中文行：作为上一行英文的原图中译
      if (!cleanSegment) {
        if (meaning && lastEnglishPhrase) {
          const phraseTokens = lastEnglishPhrase.split(/\s+/);
          if (phraseTokens.length <= 3) {
            save(lastEnglishPhrase, phraseTokens.length > 1, meaning);
          }
        }
        lastEnglishPhrase = "";
        continue;
      }

      const tokens = tokenize(cleanSegment);

      // 「单词 + (复数)/(单数)/(pl.)」只是词形标注，不是独立词条。
      // 若该词的单复数形式已收录（scarf / scarves(复数)、children / child(单数)），跳过；
      // 词条可能不在相邻行，所以检查全部已收录词而非只看上一行
      if (
        !meaning &&
        tokens.length === 1 &&
        /[（(][^）)]*[）)]/.test(trimmed) &&
        [...savedWords].some((saved) => saved !== tokens[0] && isInflectionPair(saved, tokens[0]))
      ) {
        continue;
      }

      // 本行英文最多 3 词时作为整体绑定中译，避免把释义错配给拆分出的每个单词；
      // 单复数成对出现时（apple apples）是排版/断行造成的，不能当词组；
      // 必须用完整 tokens（a lot of 的 a 不能被丢掉）
      const linePhrase =
        tokens.length > 0 &&
        tokens.length <= 3 &&
        tokens.every((token) => usableInPhrase(token)) &&
        !hasInflectionPair(tokens) &&
        !tokens.some((token) => conjunctionTokens.has(token.toLowerCase()))
          ? tokens.join(" ")
          : "";
      if (meaning && linePhrase) {
        save(linePhrase, tokens.length > 1, meaning);
      }
      lastEnglishPhrase = linePhrase;

      for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        if (token.length < 2) continue;
        if (stopWords.has(token.toLowerCase())) continue;
        save(token, false);
      }

      // 本行的词组候选（含在原行中的起止位置）
      const candidates: { start: number; end: number; text: string }[] = [];

      for (let i = 0; i < tokens.length - 1; i++) {
        const token1 = tokens[i];
        const token2 = tokens[i + 1];

        // 重复词（any any）与单复数（apple apples）都不是词组
        if (
          !token1 ||
          !token2 ||
          isInflectionPair(token1, token2) ||
          conjunctionTokens.has(token1.toLowerCase()) ||
          conjunctionTokens.has(token2.toLowerCase()) ||
          !usableInPhrase(token1) ||
          !usableInPhrase(token2)
        ) {
          continue;
        }
        const hasValidContent =
          !phraseStopWords.has(token1.toLowerCase()) || !phraseStopWords.has(token2.toLowerCase());
        if (!hasValidContent) continue;
        candidates.push({ start: i, end: i + 1, text: `${token1} ${token2}` });
      }

      for (let i = 0; i < tokens.length - 2; i++) {
        const token1 = tokens[i];
        const token2 = tokens[i + 1];
        const token3 = tokens[i + 2];

        if (
          !token1 || !token2 || !token3 ||
          hasInflectionPair([token1, token2, token3]) ||
          [token1, token2, token3].some((t) => conjunctionTokens.has(t.toLowerCase())) ||
          !usableInPhrase(token1) || !usableInPhrase(token2) || !usableInPhrase(token3)
        ) {
          continue;
        }
        // 允许 in front of / as well as 这类“虚词-实词-虚词”结构
        const validTokens = [token1, token2, token3].filter(
          (t) => !phraseStopWords.has(t.toLowerCase())
        );
        if (validTokens.length < 1) continue;
        candidates.push({ start: i, end: i + 2, text: `${token1} ${token2} ${token3}` });
      }

      // 四词固定搭配：one of the best / as soon as possible
      for (let i = 0; i < tokens.length - 3; i++) {
        const quad = [tokens[i], tokens[i + 1], tokens[i + 2], tokens[i + 3]];
        if (!quad.every((token) => token && usableInPhrase(token))) continue;
        if (hasInflectionPair(quad)) continue;
        if (quad.some((token) => conjunctionTokens.has(token.toLowerCase()))) continue;
        const validTokens = quad.filter((t) => !phraseStopWords.has(t.toLowerCase()));
        if (validTokens.length < 1) continue;
        candidates.push({ start: i, end: i + 3, text: quad.join(" ") });
      }

      // 同一行内，被更长候选完全覆盖的碎片不再单独作为词组：
      // in front of 不再拆出 in front / front of，as soon as possible 不再拆出 as soon as…
      // 同一短语出现在其他行时仍会正常识别（如单独成行的 look up）。
      for (const candidate of candidates) {
        const covered = candidates.some(
          (other) =>
            other.start <= candidate.start &&
            other.end >= candidate.end &&
            other.end - other.start > candidate.end - candidate.start
        );
        if (!covered) save(candidate.text, true);
      }
    }
  }

  // 词组成分碎片清理：只出现在词组里、自身又没有中译的单词（Day、New、Year、box、glue）
  // 是词表的组成部分，不是独立词条，不再单独展示
  const phraseTokens = new Set<string>();
  for (const item of words) {
    if (!item.isPhrase) continue;
    for (const token of item.text.split(/\s+/)) phraseTokens.add(token);
  }
  const visibleWords = words.filter(
    (item) => item.isPhrase || Boolean(item.translation) || !phraseTokens.has(item.text)
  );

  return visibleWords.sort((a, b) => {
    if (a.isPhrase !== b.isPhrase) {
      return a.isPhrase ? 1 : -1;
    }
    // 大小写不同的同形词排在一起，目录更整齐
    return a.text.toLowerCase().localeCompare(b.text.toLowerCase());
  });
}
