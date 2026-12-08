// 移动端样式自检：URL 带 ?debug-styles=1 时，把关键元素的实测样式上报到 /api/_debug/styles。
// 仅用于排查移动端设计（字号、按钮尺寸、间距等），正常访问不会触发。

const SELECTORS = [
  ".app-shell",
  ".sidebar",
  ".nav-item",
  ".page-header",
  ".page-title",
  ".panel",
  ".setting-card",
  ".setting-icon",
  ".setting-headline",
  ".settings-list",
  ".settings-list-item",
  ".settings-item-text",
  ".settings-item-chevron",
  ".settings-back",
  ".settings-detail",
  ".settings-detail-title",
  ".settings-detail-desc",
  ".settings-detail-cards",
  ".segmented",
  ".segmented button",
  ".badge",
  ".chip",
  "button",
  "a",
  "input",
  "select",
  "h1",
  "h2",
  "h3",
  "p",
];

interface ProbedNode {
  selector: string;
  tag: string;
  className: string;
  text: string;
  fontSize: string;
  lineHeight: string;
  fontWeight: string;
  color: string;
  width: number;
  height: number;
  x: number;
  y: number;
  padding: string;
  margin: string;
  borderRadius: string;
  display: string;
}

interface TouchTarget {
  text: string;
  width: number;
  height: number;
}

const round2 = (value: number) => Math.round(value * 100) / 100;

function collect() {
  const seen = new Set<Element>();
  const nodes: ProbedNode[] = [];

  for (const selector of SELECTORS) {
    const els = [...document.querySelectorAll(selector)].slice(0, 6);
    for (const el of els) {
      if (seen.has(el)) continue;
      seen.add(el);
      const cs = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      // 跳过隐藏元素（如移动端不显示的桌面区块），避免收纳 0×0 的噪声数据
      if (rect.width === 0 && rect.height === 0) continue;
      nodes.push({
        selector,
        tag: el.tagName.toLowerCase(),
        className: typeof el.className === "string" ? el.className.slice(0, 120) : "",
        text: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 60),
        fontSize: cs.fontSize,
        lineHeight: cs.lineHeight,
        fontWeight: cs.fontWeight,
        color: cs.color,
        width: round2(rect.width),
        height: round2(rect.height),
        x: round2(rect.x),
        y: round2(rect.y),
        padding: cs.padding,
        margin: cs.margin,
        borderRadius: cs.borderRadius,
        display: cs.display,
      });
    }
  }

  // 触摸目标尺寸统计：移动端按钮建议不低于 44px 高
  const touchTargets: TouchTarget[] = [...document.querySelectorAll("button, a, .nav-item")]
    .map((el) => {
      const rect = el.getBoundingClientRect();
      return {
        text: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 30),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
      };
    })
    .filter((item) => item.width > 0 && item.height > 0)
    .slice(0, 40);

  const heights = touchTargets.map((item) => item.height);

  return {
    path: location.pathname + location.search,
    title: document.title,
    theme: localStorage.getItem("asywl:theme"),
    viewport: {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      dpr: window.devicePixelRatio,
      visualWidth: window.visualViewport?.width,
      visualHeight: window.visualViewport?.height,
    },
    rootFontSize: getComputedStyle(document.documentElement).fontSize,
    media: {
      max760: matchMedia("(max-width: 760px)").matches,
      max1080: matchMedia("(max-width: 1080px)").matches,
    },
    nodes,
    touchTargets,
    touchTargetMinHeight: heights.length ? Math.min(...heights) : null,
  };
}

export function maybeRunStyleProbe(): void {
  const params = new URLSearchParams(window.location.search);
  if (params.get("debug-styles") !== "1") return;

  const run = () => {
    // 等页面完成首屏渲染和字体加载
    setTimeout(() => {
      try {
        const payload = collect();
        fetch("/api/_debug/styles", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        }).catch(() => {});
      } catch {
        // 调试功能失败不影响页面
      }
    }, 900);
  };

  if (document.readyState === "complete") run();
  else window.addEventListener("load", run, { once: true });
}
