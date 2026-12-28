// Generates the self-hosted SVGs used by the profile README:
//   assets/header.svg                 reduced-motion banner (offline)
//   assets/orbit-hd.svg, orbit.svg    opening and looping Earth (AVIF, WebP fallback)
//   assets/black-hole.svg             alternate vector footer (offline)
//   assets/cards/<repo>[.zh].svg      featured project cards
//   assets/overview[.zh].svg          stats
//   assets/languages[.zh].svg         language breakdown
// The banner embeds the offline-rendered Earth sequence.
// Earth maps: https://threejs.org/examples/textures/planets/ (atmosphere, lights, specular)
// and https://github.com/turban/webgl-earth/blob/master/images/fair_clouds_4k.png.
// Usage: GITHUB_TOKEN=... node scripts/build.mjs   (token is required for GraphQL)
// Vector footer only: node scripts/build.mjs --black-hole
// Rebuild the README animations offline (NumPy, OpenCV, Pillow 12.3.0 with libaom):
//   python scripts/art/earth-motion.py && node scripts/build.mjs --orbit
//   python scripts/art/black-hole-render.py

import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { blackHoleSvg } from "./art/black-hole.mjs";

// Follows the account automatically in Actions, so a future rename needs no edit here.
const LOGIN = process.env.GITHUB_REPOSITORY_OWNER || "OddlyLabs";
const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ASSETS = join(ROOT, "assets");

// Keep in sync with the card grid in README.md / README.en.md.
export const FEATURED = [
  {
    repo: "FreeBuff2API", group: "ai", icon: "gateway",
    zh: ["本地 FreeBuff 网关，兼容 OpenAI", "和 Anthropic，支持 Windows 一键启动"],
    en: ["Local FreeBuff gateway for OpenAI and", "Anthropic, with a Windows launcher"],
  },
  {
    repo: "codex-longwatch", group: "ai", icon: "pulse",
    zh: ["守护长时间运行的 Codex 任务，", "过载、断线或重启后自动接续"],
    en: ["Resume long Codex tasks after", "overloads, disconnects or restarts"],
  },
  {
    repo: "CodexPanel", group: "ai", icon: "panel",
    zh: ["基于 Tauri 的 Codex 桌面控制面板，", "支持从远程浏览器接入"],
    en: ["Control Codex from a local Tauri app", "or a remote browser"],
  },
  {
    repo: "Codex-Desktop-Linux", group: "ai", icon: "box",
    zh: ["自动为 Codex 桌面应用构建", "Linux 上的 Debian 安装包"],
    en: ["Automatically build Debian packages", "for the Codex desktop app"],
  },
  {
    repo: "CF-BEST", group: "desktop", icon: "cloud",
    zh: ["在桌面端测速、验证 Cloudflare IP，", "每天自动选出更快的地址"],
    en: ["Test Cloudflare IPs on your desktop", "and pick the fastest ones daily"],
  },
  {
    repo: "TDesign-GPUI", group: "desktop", icon: "tiles",
    zh: ["用 Rust 和 GPUI 原生实现", "TDesign React 桌面组件库"],
    en: ["Native Rust implementation of the", "TDesign React components for GPUI"],
  },
  {
    repo: "QoderDesign", group: "desktop", icon: "layers",
    zh: ["免构建 UI 设计系统，含设计令牌、", "9 套主题、30 多个组件和 125 个图标"],
    en: ["Build-free UI kit with design tokens,", "9 themes, 30+ components and 125 icons"],
  },
  {
    repo: "lightpaper", group: "desktop", icon: "landscape",
    zh: ["安全轻量的 Tauri 壁纸管理器，", "支持本地图库和自定义壁纸来源"],
    en: ["Lightweight Tauri wallpaper manager", "with local galleries and custom sources"],
  },
  {
    repo: "FullCharge", group: "device", icon: "battery",
    zh: ["Android 充电通知与全屏提醒，支持", "目标电量、夜间勿扰和自动更新"],
    en: ["Android charge alerts, quiet hours,", "full-screen mode and auto-updates"],
  },
  {
    repo: "Teambox", group: "device", icon: "group",
    zh: ["开源团建工具箱「怪团建」，支持", "自动识别并点击腾讯视频的举手 +1"],
    en: ["Team activity tools for Android with", "automatic +1 taps in Tencent Video"],
  },
  {
    repo: "ClearFrame", group: "device", icon: "frames",
    zh: ["单独调整 GNOME 桌面上 Dock、", "顶栏和窗口的透明度"],
    en: ["Adjust the transparency of the GNOME", "dock, top bar and windows"],
  },
  {
    repo: "gnome-topline", group: "device", icon: "status",
    zh: ["把系统状态放进 GNOME 顶栏，", "按需组合要显示的模块"],
    en: ["A compact, modular system monitor", "for the GNOME top bar"],
  },
  {
    repo: "DOUYIN_EMOJI", group: "web", icon: "smile",
    zh: ["批量下载抖音表情包"],
    en: ["Download Douyin stickers in batches"],
  },
  {
    repo: "Feishu_Downloader", group: "web", icon: "download",
    zh: ["一键保存飞书文档，离线也能阅读"],
    en: ["Save Feishu (Lark) documents in one", "click for offline reading"],
  },
  {
    repo: "PixelSign", group: "web", icon: "pen",
    zh: ["把个性签名做成图片"],
    en: ["Turn a personal signature into an image"],
  },
  {
    repo: "CozyDo", group: "web", icon: "palette",
    zh: ["用浏览器扩展管理 LINUX DO 论坛主题"],
    en: ["Manage themes for the LINUX DO forum", "with a browser extension"],
  },
];

// Colour pairs are tuned independently for paper and night backgrounds.
const PALETTES = {
  ai:      { light: "#92501d", dark: "#ffcf89", wash: "#f5ad58" },
  desktop: { light: "#006969", dark: "#78e3dc", wash: "#38c5c9" },
  device:  { light: "#6441aa", dark: "#c3adff", wash: "#a187f7" },
  web:     { light: "#a03958", dark: "#ffacc0", wash: "#ef86a6" },
};

const GROUP_LABELS = {
  ai: { zh: "AI 智能体工具链", en: "AI AGENT TOOLS" },
  desktop: { zh: "原生桌面与设计系统", en: "DESKTOP & DESIGN" },
  device: { zh: "Android 与 Linux 小工具", en: "ANDROID & LINUX" },
  web: { zh: "Web 与效率工具", en: "WEB & PRODUCTIVITY" },
};

const ICONS = {
  gateway: "M4 6h13m-4-4 4 4-4 4M20 18H7m4-4-4 4 4 4M3 11v3m18-4v3",
  pulse: "M2 12h5l3-8 4 16 3-8h5M4.7 7A9 9 0 0 1 18 5m1.3 12A9 9 0 0 1 6 19",
  panel: "M4 3.5h16q2 0 2 2v13q0 2-2 2H4q-2 0-2-2v-13q0-2 2-2ZM2 8h20M10 8v12m3-8h5m-5 4h3",
  box: "m12 2 9.5 5.3v10L12 22l-9.5-4.7v-10ZM2.8 7.5 12 13l9.2-5.5M12 13v8.5M7.3 4.7l9.4 5.4v4",
  cloud: "M8 18H6A4.5 4.5 0 1 1 6.6 9a6.5 6.5 0 0 1 12.8 1.5A3.9 3.9 0 0 1 19 18h-2M15 11l-5 4h5l-5 6",
  tiles: "M3 3h7v7H3zM3 14h7v7H3zM14 14h7v7h-7zM17.5 2v9M13 6.5h9",
  layers: "m12 2 10 5.6L12 13 2 7.6ZM2 12l10 5.5L22 12M2 16.5 12 22l10-5.5",
  landscape: "M4 3.5h16q2 0 2 2v13q0 2-2 2H4q-2 0-2-2v-13q0-2 2-2Zm-1.5 14L8 12l4 4 4-6 6 7M9.5 8a1.6 1.6 0 1 1-3.2 0 1.6 1.6 0 1 1 3.2 0Z",
  battery: "M6 7H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h2m9 0h2a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-2m7 3v4M12 3l-5 10h7l-5 8",
  group: "M14 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM2 20a8 6 0 0 1 16 0M17 4.5a4 4 0 0 1 0 7m2 3a6 6 0 0 1 3 5",
  frames: "M8 8H2V2h14v6M2 8v8h6M8 8h14v14H8zM12 12h6m-6 4h3",
  status: "M2 5h20v14H2zM6 15v-3m4 3V9m4 6v-5m4 5v-2",
  smile: "M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0ZM8.5 9v1m7-1v1M8 14a4.5 4.5 0 0 0 8 0",
  download: "M12 3v12m-5-5 5 5 5-5M3 15v4q0 2 2 2h14q2 0 2-2v-4",
  pen: "M4 20l2-11 10-5 4 4-5 10ZM4 20l6-6m3-2a1.8 1.8 0 1 1-3.6 0 1.8 1.8 0 1 1 3.6 0ZM17 2l5 5",
  palette: "M21.7 11a9.7 9.7 0 1 0-9.7 10.7q3.3 0 2.1-3.3T17 15q4.7.4 4.7-4ZM7 13h.1M9 8h.1M14 7h.1M17 10h.1",
};

const SANS = "-apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', 'Noto Sans CJK SC', Arial, sans-serif";
const MONO = "'SFMono-Regular', 'Cascadia Mono', Consolas, 'Liberation Mono', monospace";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

// A single self-contained image works in GitHub's image proxy and in offline previews.
async function headerSvg() {
  const template = await readFile(join(ROOT, "scripts/art/header.svg"), "utf8");
  const horizon = await readFile(join(ROOT, "scripts/art/horizon.webp"), "base64");
  return template.replace('href="horizon.webp"', `href="data:image/webp;base64,${horizon}"`);
}

async function orbitSvg(file, format) {
  const art = join(ROOT, "scripts/art");
  const cat = await readFile(join(art, "catmark.svg"), "utf8");
  const catArtwork = cat.match(/<svg[^>]*>([\s\S]+)<\/svg>/)?.[1].trim();
  if (!catArtwork) throw new Error("Missing cat artwork in scripts/art/catmark.svg");

  const intro = await readFile(join(art, "orbit.svg"), "utf8");
  const earth = await readFile(join(ASSETS, file), "base64");
  return intro
    .replace("<!-- cat -->", catArtwork)
    .replace("earth-smooth.webp", "data:image/" + format + ";base64," + earth);
}

function theme(palette) {
  return `<style>
    svg { --paper:#fafbff; --ink:#15213b; --body:#3d4b64; --muted:#55657e; --line:#d5deeb;
          --accent:${palette.light}; --wash:${palette.wash}; --tint:.13; --filigree:.38; --foil:#fff }
    @media (prefers-color-scheme: dark) {
      svg { --paper:#10192b; --ink:#f4f7ff; --body:#c6d2e6; --muted:#a0b1cd; --line:#303e56;
            --accent:${palette.dark}; --tint:.11; --filigree:.42; --foil:#202c42 }
    }
    text { font-family:${SANS}; fill:var(--ink) }
    .description { fill:var(--body); font-size:15px }
    .label { fill:var(--muted); font-size:13.5px }
    @media (max-width:350px) {
      .description { font-size:16.5px }
      .project { font-size:20px }
      .label { font-size:14px }
    }
    @media (max-width:310px) {
      .description { font-size:17.5px }
      .label { font-size:15px }
    }
    .number { font-family:${MONO}; font-variant-numeric:tabular-nums }
  </style>`;
}

const STAR = "M8 1.5 10 5.7 14.8 6.4 11.4 9.7 12.2 14.5 8 12.2 3.8 14.5 4.6 9.7 1.2 6.4 6 5.7Z";
const SPARK = "M0-9Q.8-.8 8 0Q.8.8 0 9Q-.8.8-8 0Q-.8-.8 0-9";

// A restrained set of contour lines keeps the right side atmospheric without
// competing with the project name and description.
function engraving(group) {
  const paths = [];
  for (let i = 0; i < 9; i++) {
    switch (group) {
      case "ai":
        paths.push(`<ellipse cx="430" cy="174" rx="${82 + i * 13}" ry="${22 + i * 4}" transform="rotate(${-38 + i * 2} 430 174)"/>`);
        break;
      case "desktop":
        paths.push(`<path d="M260 ${168 - i * 3}C340 ${92 + i * 3} 406 ${198 - i * 5} 516 ${60 + i * 6}"/>`);
        break;
      case "device":
        paths.push(`<ellipse cx="${438 + i * 3}" cy="102" rx="${34 + i * 7}" ry="${112 - i * 5}" transform="rotate(${i * 4 - 64} 438 102)"/>`);
        break;
      case "web":
        paths.push(`<path d="M252 ${136 + i * 3}C336 ${214 - 5 * i} ${410 + 3 * i} 40 520 ${112 + 3 * i}"/>`);
        break;
    }
  }
  return paths.join("\n      ");
}

export function cardSvg(item, repo, lang) {
  const palette = PALETTES[item.group];
  const language = repo.primaryLanguage ?? { name: "Markdown", color: "#8b949e" };
  const lines = item[lang];
  const firstLine = lines.length === 1 ? 105 : 91;
  const description = lines.map((line, index) =>
    `<text x="28" y="${firstLine + index * 23}" class="description">${esc(line)}</text>`
  ).join("\n    ");
  const title = esc(item.repo);
  const summary = esc(lines.join(lang === "zh" ? "" : " "));
  const stars = repo.stargazerCount.toLocaleString("en-US");
  const starLabel = lang === "zh" ? "星标" : "stars";
  const groupLabel = esc(GROUP_LABELS[item.group][lang]);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="520" height="190" viewBox="0 0 520 190" role="img" aria-labelledby="title">
  <title id="title">${title} · ${summary} · ${esc(language.name)} · ★ ${stars}</title>
  ${theme(palette).replace(".description { fill:var(--body); font-size:15px }", ".description { fill:var(--body); font-size:15.5px } .eyebrow { fill:var(--muted); font-size:10.5px; font-weight:650; letter-spacing:1.35px } .project { fill:var(--ink); font-size:23px; font-weight:680; letter-spacing:-.55px }")}
  <defs>
    <clipPath id="edge"><rect x="2.5" y="2.5" width="515" height="185" rx="18"/></clipPath>
    <linearGradient id="tint" x2="1" y2=".2">
      <stop stop-color="var(--wash)" stop-opacity=".28"/>
      <stop offset=".48" stop-color="var(--wash)" stop-opacity="0"/>
      <stop offset="1" stop-color="var(--wash)" stop-opacity=".14"/>
    </linearGradient>
    <linearGradient id="etch" x1="278" y1="108" x2="520" y2="160" gradientUnits="userSpaceOnUse">
      <stop stop-color="var(--accent)" stop-opacity="0"/>
      <stop offset=".52" stop-color="var(--accent)" stop-opacity=".2"/>
      <stop offset="1" stop-color="var(--accent)" stop-opacity=".7"/>
    </linearGradient>
    <linearGradient id="enamel" x2=".7" y2="1">
      <stop stop-color="var(--foil)"/>
      <stop offset="1" stop-color="var(--wash)" stop-opacity=".24"/>
    </linearGradient>
    <radialGradient id="orb" cx="68%" cy="47%" r="62%">
      <stop stop-color="var(--wash)" stop-opacity=".26"/>
      <stop offset=".56" stop-color="var(--wash)" stop-opacity=".08"/>
      <stop offset="1" stop-color="var(--wash)" stop-opacity="0"/>
    </radialGradient>
    <filter id="orbBlur"><feGaussianBlur stdDeviation="16"/></filter>
  </defs>
  <g clip-path="url(#edge)">
    <rect width="520" height="190" fill="var(--paper)"/>
    <rect width="520" height="190" fill="url(#tint)" opacity="var(--tint)"/>
    <ellipse cx="438" cy="90" rx="156" ry="104" fill="url(#orb)" filter="url(#orbBlur)"/>
    <g fill="none" stroke="url(#etch)" stroke-width=".9" opacity="var(--filigree)">
      ${engraving(item.group)}
    </g>
    <g fill="none" stroke="var(--accent)" stroke-linecap="round" opacity=".68">
      <path d="M390 28h74" stroke-width="1.4"/>
      <path d="M390 28h20" stroke-width="3.5"/>
      <circle cx="480" cy="28" r="2.2" fill="var(--accent)" stroke="none"/>
    </g>
    <g transform="translate(28 22)">
      <rect width="44" height="44" rx="14" fill="url(#enamel)" stroke="var(--accent)" stroke-opacity=".35"/>
      <path d="${ICONS[item.icon]}" transform="translate(8.7 8.7) scale(1.06)" fill="none" stroke="var(--accent)" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
    <text class="eyebrow" x="88" y="31">${groupLabel}</text>
    <text class="project" x="88" y="58">${title}</text>
    <path d="M475 53l13-13m-12 0h12v12" fill="none" stroke="var(--accent)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
    ${description}
    <path d="M28 151H492" stroke="var(--line)"/>
    <circle cx="30" cy="170" r="5" fill="${language.color ?? "#8b949e"}" stroke="var(--body)" stroke-opacity=".2"/>
    <text x="43" y="174.5" class="label">${esc(language.name)}</text>
    <path d="M151 164v12" stroke="var(--line)"/>
    <path d="${STAR}" transform="translate(169 162)" fill="var(--accent)" fill-opacity=".15" stroke="var(--accent)" stroke-width="1.35" stroke-linejoin="round"/>
    <text x="191" y="174.5" class="label number">${stars} ${starLabel}</text>
  </g>
  <rect x="2.5" y="2.5" width="515" height="185" rx="18" fill="none" stroke="var(--line)"/>
</svg>
`;
}

function panelSvg(title, content) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="190" viewBox="0 0 400 190" role="img" aria-label="${esc(title)}">
  ${theme(PALETTES.ai)}
  <defs>
    <radialGradient id="light" cx="1" cy="0" r="1">
      <stop stop-color="#829fea" stop-opacity=".13"/><stop offset="1" stop-color="#829fea" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect x="2.5" y="2.5" width="395" height="185" rx="16" fill="var(--paper)" stroke="var(--line)"/>
  <rect x="2.5" y="2.5" width="395" height="185" rx="16" fill="url(#light)"/>
  ${content}
</svg>
`;
}

function overviewSvg(stats, lang) {
  const labels = lang === "zh"
    ? ["原创仓库", "获得的星标", "关注者", "近一年贡献"]
    : ["Original repos", "Stars received", "Followers", "Contributions (1y)"];
  const values = [stats.repos, stats.stars, stats.followers, stats.contributions];
  const metrics = labels.map((label, i) => {
    const x = i % 2 === 0 ? 26 : 225;
    const y = i < 2 ? 54 : 134;
    return `<g transform="translate(${x} ${y})">
    <text font-size="31" font-weight="650" letter-spacing="-1">${values[i].toLocaleString("en-US")}</text>
    <text y="22" class="label">${label}</text>
  </g>`;
  });
  return panelSvg(labels.map((label, i) => `${label} ${values[i]}`).join(" · "), `<path d="M200 24V84M200 106V166M26 95H189M211 95H374" stroke="var(--line)"/>
  <path d="${SPARK}" transform="translate(200 95)" fill="var(--accent)"/>
  ${metrics.join("\n  ")}`);
}

function languagesSvg(languages, lang) {
  const title = lang === "zh" ? "编程语言占比（按代码量）" : "Languages by code size";
  const legend = languages.map(({ name, color, share }, index) => {
    const label = lang === "zh" && name === "Other" ? "其他" : name;
    const x = index % 2 === 0 ? 24 : 216;
    const y = 81 + Math.floor(index / 2) * 37;
    return `<g transform="translate(${x} ${y})">
    <circle cx="5" cy="-4.5" r="4.8" fill="${color}"/>
    <text x="18" font-size="${label.length > 13 ? 11 : 13.5}">${esc(label)}</text>
    <text x="160" text-anchor="end" class="number label">${(share * 100).toFixed(1)}%</text>
  </g>`;
  });
  return panelSvg(title, `<text x="24" y="41" font-size="16" font-weight="600">${title}</text>
  ${legend.join("\n  ")}`);
}

async function fetchProfile(token) {
  const query = `query($login: String!) {
    user(login: $login) {
      followers { totalCount }
      contributionsCollection { contributionCalendar { totalContributions } }
      repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) {
        nodes {
          name stargazerCount
          primaryLanguage { name color }
          languages(first: 10, orderBy: { field: SIZE, direction: DESC }) { edges { size node { name color } } }
        }
      }
    }
  }`;
  const res = await fetch("https://api.github.com/graphql", {
    method: "POST",
    headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": LOGIN },
    body: JSON.stringify({ query, variables: { login: LOGIN } }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(`GitHub GraphQL failed: ${JSON.stringify(json.errors ?? json)}`);
  return json.data.user;
}

async function write(path, content) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content);
}

async function main() {
  if (!process.argv.includes("--black-hole")) {
    await write(join(ASSETS, "orbit-hd.svg"), await orbitSvg("earth.avif", "avif"));
    await write(join(ASSETS, "orbit.svg"), await orbitSvg("earth-smooth.webp", "webp"));
  }
  if (process.argv.includes("--orbit")) return;

  await write(join(ASSETS, "black-hole.svg"), blackHoleSvg());
  if (process.argv.includes("--black-hole")) return;

  await write(join(ASSETS, "header.svg"), await headerSvg());

  const token = process.env.GITHUB_TOKEN;
  if (!token) {
    console.warn("GITHUB_TOKEN not set: only the headers and footer were rebuilt.");
    return;
  }
  const user = await fetchProfile(token);
  const repos = new Map(user.repositories.nodes.map((r) => [r.name, r]));

  for (const item of FEATURED) {
    const repo = repos.get(item.repo);
    if (!repo) throw new Error(`Featured repo not found or not public: ${item.repo}`);
    await write(join(ASSETS, "cards", `${item.repo}.svg`), cardSvg(item, repo, "en"));
    await write(join(ASSETS, "cards", `${item.repo}.zh.svg`), cardSvg(item, repo, "zh"));
  }

  const bytes = new Map();
  for (const r of user.repositories.nodes) {
    for (const { size, node } of r.languages.edges) {
      const prev = bytes.get(node.name) ?? { name: node.name, color: node.color ?? "#8b949e", size: 0 };
      prev.size += size;
      bytes.set(node.name, prev);
    }
  }
  const total = [...bytes.values()].reduce((s, l) => s + l.size, 0) || 1;
  const sorted = [...bytes.values()].sort((a, b) => b.size - a.size);
  const top = sorted.slice(0, 5).map((l) => ({ ...l, share: l.size / total }));
  const rest = sorted.slice(5).reduce((s, l) => s + l.size, 0);
  if (rest) top.push({ name: "Other", color: "#75819b", share: rest / total });

  const stats = {
    repos: user.repositories.nodes.length,
    stars: user.repositories.nodes.reduce((s, r) => s + r.stargazerCount, 0),
    followers: user.followers.totalCount,
    contributions: user.contributionsCollection.contributionCalendar.totalContributions,
  };
  for (const lang of ["en", "zh"]) {
    const suffix = lang === "zh" ? ".zh.svg" : ".svg";
    await write(join(ASSETS, `overview${suffix}`), overviewSvg(stats, lang));
    await write(join(ASSETS, `languages${suffix}`), languagesSvg(top, lang));
  }
  console.log(`Built headers, footer, ${FEATURED.length} cards x2 and overview`, stats);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
