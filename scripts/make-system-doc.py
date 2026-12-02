# -*- coding: utf-8 -*-
"""生成 AsyWL 系统说明 Word 文档（标准 OOXML，不依赖第三方库）。"""
import os
import zipfile
from xml.sax.saxutils import escape

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "docs", "AsyWL-系统说明.docx")
EAST_ASIA = "微软雅黑"

W_NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'


def esc(text):
    return escape(str(text))


def run(text, bold=False, italic=False, size=None, color=None, font=None):
    props = []
    if font:
        props.append('<w:rFonts w:ascii="%s" w:hAnsi="%s" w:eastAsia="%s"/>' % (font, font, EAST_ASIA))
    if bold:
        props.append("<w:b/>")
    if italic:
        props.append("<w:i/>")
    if color:
        props.append('<w:color w:val="%s"/>' % color)
    if size:
        props.append('<w:sz w:val="%d"/><w:szCs w:val="%d"/>' % (size, size))
    rpr = "<w:rPr>%s</w:rPr>" % "".join(props) if props else ""
    body = esc(text).replace("\n", "</w:t><w:br/><w:t xml:space=\"preserve\">")
    return '<w:r>%s<w:t xml:space="preserve">%s</w:t></w:r>' % (rpr, body)


class Doc:
    def __init__(self):
        self.body = []

    def para(self, text="", style=None, bold=False, size=None, color=None, font=None,
             align=None, before=0, after=120, line=360, ind=None, hanging=None, shade=None,
             keep_next=False, border_bottom=None):
        ppr = []
        if style:
            ppr.append('<w:pStyle w:val="%s"/>' % style)
        if keep_next:
            ppr.append("<w:keepNext/>")
        if shade:
            ppr.append('<w:shd w:val="clear" w:color="auto" w:fill="%s"/>' % shade)
        if border_bottom:
            ppr.append('<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="2" w:color="%s"/></w:pBdr>' % border_bottom)
        ppr.append('<w:spacing w:before="%d" w:after="%d" w:line="%d" w:lineRule="auto"/>' % (before, after, line))
        if ind is not None:
            if hanging:
                ppr.append('<w:ind w:left="%d" w:hanging="%d"/>' % (ind, hanging))
            else:
                ppr.append('<w:ind w:left="%d" w:right="0"/>' % ind)
        if align:
            ppr.append('<w:jc w:val="%s"/>' % align)
        content = run(text, bold=bold, size=size, color=color, font=font) if text else ""
        self.body.append("<w:p><w:pPr>%s</w:pPr>%s</w:p>" % ("".join(ppr), content))

    def h1(self, text):
        self.para(text, style="Heading1", before=360, after=160, line=280, keep_next=True,
                  border_bottom="D1D5DB")

    def h2(self, text):
        self.para(text, style="Heading2", before=240, after=100, line=280, keep_next=True)

    def h3(self, text):
        self.para(text, style="Heading3", before=160, after=80, line=280, keep_next=True)

    def p(self, text, **kw):
        kw.setdefault("after", 100)
        self.para(text, **kw)

    def bullet(self, text, level=0):
        ind = 480 + level * 300
        self.para("•  " + text, ind=ind, hanging=280, after=60, line=320)

    def code(self, lines):
        for line in lines:
            if line:
                self.para(line, style="Code", after=0, line=240, ind=200, shade="F1F5F9")
            else:
                self.para("", after=0, line=240)
        self.para("", after=80, line=240)

    def table(self, headers, rows, widths, font_size=18):
        total = sum(widths)
        grid = "".join('<w:gridCol w:w="%d"/>' % w for w in widths)
        borders = (
            "<w:tblBorders>"
            '<w:top w:val="single" w:sz="4" w:space="0" w:color="D1D5DB"/>'
            '<w:left w:val="single" w:sz="4" w:space="0" w:color="D1D5DB"/>'
            '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="D1D5DB"/>'
            '<w:right w:val="single" w:sz="4" w:space="0" w:color="D1D5DB"/>'
            '<w:insideH w:val="single" w:sz="4" w:space="0" w:color="D1D5DB"/>'
            '<w:insideV w:val="single" w:sz="4" w:space="0" w:color="D1D5DB"/>'
            "</w:tblBorders>"
        )
        tbl = ['<w:tbl><w:tblPr><w:tblW w:w="%d" w:type="dxa"/>%s'
               '<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>%s</w:tblGrid>'
               % (total, borders, grid)]

        def cell(text, width, header=False):
            shade = '<w:shd w:val="clear" w:color="auto" w:fill="D1FAE5"/>' if header else ""
            ppr = ('<w:pPr><w:spacing w:before="20" w:after="20" w:line="260" w:lineRule="auto"/>'
                   "%s</w:pPr>" % shade)
            return ('<w:tc><w:tcPr><w:tcW w:w="%d" w:type="dxa"/></w:tcPr><w:p>%s%s</w:p></w:tc>'
                    % (width, ppr, run(text, bold=header, size=font_size)))

        tbl.append("<w:tr>" + "".join(cell(h, w, True) for h, w in zip(headers, widths)) + "</w:tr>")
        for row in rows:
            cells = []
            for value, width in zip(row, widths):
                cells.append(cell(value, width))
            tbl.append("<w:tr>" + "".join(cells) + "</w:tr>")
        tbl.append("</w:tbl>")
        self.body.append("".join(tbl))
        self.para("", after=80, line=240)

    def page_break(self):
        self.body.append('<w:p><w:r><w:br w:type="page"/></w:r></w:p>')

    def save(self, path):
        sect = (
            "<w:sectPr>"
            '<w:pgSz w:w="11906" w:h="16838"/>'
            '<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" '
            'w:header="720" w:footer="720" w:gutter="0"/>'
            "</w:sectPr>"
        )
        document = ('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
                    "<w:document %s><w:body>%s%s</w:body></w:document>"
                    % (W_NS, "".join(self.body), sect))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as zf:
            zf.writestr("[Content_Types].xml", CONTENT_TYPES)
            zf.writestr("_rels/.rels", RELS)
            zf.writestr("word/document.xml", document)
            zf.writestr("word/styles.xml", STYLES)
            zf.writestr("word/_rels/document.xml.rels", DOC_RELS)
            zf.writestr("docProps/core.xml", CORE)
            zf.writestr("docProps/app.xml", APP)


CONTENT_TYPES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
</Types>"""

RELS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>"""

DOC_RELS = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>"""

STYLES = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults>
<w:rPrDefault><w:rPr>
<w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:eastAsia="微软雅黑" w:cs="Times New Roman"/>
<w:sz w:val="22"/><w:szCs w:val="22"/><w:color w:val="1F2937"/>
</w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="100" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault>
</w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
<w:pPr><w:outlineLvl w:val="0"/></w:pPr>
<w:rPr><w:b/><w:sz w:val="32"/><w:szCs w:val="32"/><w:color w:val="064E3B"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
<w:pPr><w:outlineLvl w:val="1"/></w:pPr>
<w:rPr><w:b/><w:sz w:val="26"/><w:szCs w:val="26"/><w:color w:val="065F46"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>
<w:pPr><w:outlineLvl w:val="2"/></w:pPr>
<w:rPr><w:b/><w:sz w:val="22"/><w:szCs w:val="22"/><w:color w:val="111827"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Code"><w:name w:val="Code"/><w:basedOn w:val="Normal"/>
<w:pPr><w:ind w:left="200" w:right="0"/><w:spacing w:before="0" w:after="0" w:line="240" w:lineRule="auto"/></w:pPr>
<w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:eastAsia="微软雅黑"/><w:sz w:val="18"/><w:szCs w:val="18"/><w:color w:val="0F172A"/></w:rPr></w:style>
</w:styles>"""

CORE = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties"
xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"
xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<dc:title>AsyWL（忆廿）系统说明</dc:title>
<dc:creator>AsyWL 项目</dc:creator>
<cp:lastModifiedBy>AsyWL 项目</cp:lastModifiedBy>
<dcterms:created xsi:type="dcterms:W3CDTF">2026-11-18T00:00:00Z</dcterms:created>
<dcterms:modified xsi:type="dcterms:W3CDTF">2026-11-18T00:00:00Z</dcterms:modified>
</cp:coreProperties>"""

APP = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"
xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
<Application>Microsoft Office Word</Application>
</Properties>"""


def build():
    d = Doc()

    # ── 封面区 ──
    d.para("", after=600, line=240)
    d.para("AsyWL（忆廿）系统说明", style="Title", size=56, color="064E3B", bold=True,
           align="center", after=160, line=320)
    d.para("技术底座、系统原理与三端运行位置", size=28, color="065F46",
           align="center", after=80, line=320)
    d.para("", after=200, line=240)
    d.para("项目路径：D:\\Test\\Person\\Word-app", size=20, color="4B5563", align="center", after=40)
    d.para("整理日期：2026-11-18　　用途：2026-11-19 实习中期答辩", size=20, color="4B5563",
           align="center", after=40)
    d.para("说明：本文技术细节均来自源码实际阅读与依赖版本核对；标注「未核实」的内容未经实测。",
           size=19, color="6B7280", align="center", after=0)

    d.para("", after=900, line=240)
    d.para("文档内容", size=22, bold=True, color="065F46", align="center", after=120)
    d.para("一、这个系统是基于什么的", size=20, color="374151", align="center", after=40)
    d.para("二、这些都是在云服务器上运行的吗", size=20, color="374151", align="center", after=0)

    d.page_break()

    # ── 第一部分 ──
    d.h1("一、这个系统是基于什么的")

    d.h2("1.1 一句话概括")
    d.p("AsyWL 采用三层 Web 架构：React 前端 + Express API + SQLite 数据库（通过 sql.js 在内存中运行、"
        "写操作后整库导出落盘）。同一套代码分别用 Electron 打包成 Windows/macOS 桌面版，"
        "用 Capacitor 打包成 Android 版，另有一份部署在云服务器上的 Web 版。")

    d.h2("1.2 技术底座（实际安装版本，已核对 node_modules）")
    d.table(
        ["层", "技术", "实际版本", "依据"],
        [
            ["前端框架", "React + TypeScript", "18.3.1 / 5.9.3", "node_modules"],
            ["构建", "Vite（rolldown-vite）", "7.3.1", "package.json:75"],
            ["样式", "Tailwind CSS + shadcn/ui 组件模式", "3.4.19", "package.json、README.md:96"],
            ["路由", "react-router-dom 7", "7.x", "package.json:48-49"],
            ["图标/交互", "lucide-react、Radix UI、sonner", "—", "package.json:26-35"],
            ["表格导出", "xlsx-js-style", "1.2.0", "package.json:54"],
            ["后端", "Express（ESM + tsx）", "4.22.2", "server/server.ts:1-11"],
            ["数据库", "SQLite（sql.js，WASM 版）", "1.14.1", "server/server.ts:7,31"],
            ["文档解析", "mammoth（docx）、pdf-parse、xlsx-js-style", "1.13.0 / 2.4.5 / 1.2.0", "server/server.ts:9-11"],
            ["桌面", "Electron + electron-builder", "45.3.3 / 26.18.0", "package.json:67-68"],
            ["移动", "Capacitor", "8.6.2", "package.json:25-26"],
            ["其他", "zod、axios", "—", "package.json"],
        ],
        [1300, 3300, 2300, 2126],
    )

    d.h2("1.3 三种形态的运行方式")
    d.h3("（1）Web 版")
    d.bullet("开发时 Vite 把 /api 代理到 localhost:3001（vite.config.ts:22-29）。")
    d.bullet("生产模式下，服务端同时托管前端静态文件，SPA 回退到 index.html（server/server.ts:1886-1893）。")
    d.bullet("部署脚本 deploy.sh:6-8,63 写的是 root@8.134.124.64、目录 /data/the-word、pm2 进程名 the-word。")

    d.h3("（2）桌面版")
    d.bullet("Electron 主进程先启动内置 API 服务，再用窗口加载本地地址。")
    d.bullet("找一个空闲端口，强制设置 HOST=127.0.0.1、NODE_ENV=production、"
             "SQLITE_DB_PATH=<userData>/data/word_app.db（electron/main.mjs:98-111）。")
    d.bullet("轮询 /api/health，直到服务可用才创建窗口（electron/main.mjs:71-96,119）。")
    d.bullet("窗口 1280×860，开启 contextIsolation: true、nodeIntegration: false、sandbox: true"
             "（electron/main.mjs:125-140）。")
    d.bullet("数据在 %APPDATA%\\AsyWL\\data\\word_app.db；密钥从 userData/.env、"
             "安装包 resources/env/.env、项目根 .env 三处按优先级查找（electron/main.mjs:61-69）。")
    d.bullet("单实例锁见 electron/main.mjs:14-17。")

    d.h3("（3）Android 版")
    d.bullet("Capacitor 把同一份 dist 打包进 WebView，API 指向线上服务，手机上不启动本地后端"
             "（capacitor.config.ts、.env.android）。")

    d.p("三种形态的请求路径与数据位置如下表：", after=60)
    d.table(
        ["形态", "请求路径", "数据库位置"],
        [
            ["Web 版", "浏览器 → 8.134.124.64:3001（同一个 Express 托管 dist 与 API）",
             "云服务器 data/word_app.db"],
            ["桌面版", "Electron 窗口 → 127.0.0.1:随机端口（安装包内置 Express）",
             "%APPDATA%\\AsyWL\\data\\word_app.db"],
            ["Android 版", "Capacitor WebView → 8.134.124.64:3001",
             "云服务器 data/word_app.db"],
        ],
        [1400, 4400, 3226],
        font_size=17,
    )

    d.h2("1.4 数据层")
    d.p("sql.js 的工作方式：数据库加载到内存，每次写操作通过 db.export() 把整个数据库导出成 Buffer 写回文件"
        "（server/server.ts:114-121）。因此代码里有两个必须遵守的细节：")
    d.bullet("dbRun() 必须先读 last_insert_rowid() 再落盘——export() 会重置该值（server/server.ts:135-145）。")
    d.bullet("批量写入放进事务，只落盘一次（server/server.ts:147-159）。")

    d.p("数据库共 5 张表（server/server.ts:48-108）：", after=60)
    d.table(
        ["表", "作用", "关键字段"],
        [
            ["word_info", "单词信息永久缓存（全局共享）", "word UNIQUE、phonetic、translation"],
            ["recognition_record", "一次识别记录", "owner、image_name、recognized_words、status"],
            ["word_recognition", "记录与单词关联", "record_id、word"],
            ["wordbook", "生词本 + 复习状态", "owner、UNIQUE(owner, word)、status、ease、due_at"],
            ["study_record", "学习行为流水", "owner、action（add/review_*/quiz_*）、quality"],
        ],
        [2200, 2900, 3926],
        font_size=17,
    )
    d.p("索引：wordbook(owner, due_at)、wordbook(owner, created_at)、"
        "study_record(owner, created_at)、recognition_record(owner, id)。")

    d.h2("1.5 核心链路")

    d.h3("1.5.1 识别 → 清洗 → 补全音标和中译")
    d.code([
        "图片 → /api/ocr → 百度 accurate_basic(CHN_ENG)",
        "文档 → /api/extract-text → xlsx-js-style / mammoth / pdf-parse / 纯文本",
        "        ↓",
        "   extractEnglishWords() 清洗",
        "        ↓",
        "   /api/words → 三源音标并行 + 双源翻译 → 写入 word_info 缓存",
    ])
    d.bullet("OCR：百度智能云 accurate_basic，language_type: CHN_ENG，OAuth token 缓存在内存，"
             "提前 60 秒过期（server/server.ts:292-370）。")
    d.bullet("文档：Excel/CSV 逐 Sheet 展平，Word 走 mammoth，PDF 走 pdf-parse，单文件上限 30MB"
             "（server/server.ts:373-407）。")
    d.bullet("清洗（src/utils/extractWords.ts）：先剥离 /.../ 音标，只保留字母、空格、撇号和连字符；"
             "过滤停用词；同一行 ≤3 个英文词会作为整体词组并绑定该行中文释义；生成 2 词、3 词词组；"
             "不区分大小写去重。")
    d.bullet("音标：FreeDict（优先 -uk）、有道 dict.youdao.com/jsonapi（ukphone→usphone）、"
             "剑桥词典 HTML 三源并行，取第一个合法结果，英式优先（server/server.ts:506-646）。")
    d.bullet("中译：百度翻译 texttrans/v1 优先，失败降级有道；再用 simplifyTranslation() 去掉词性和括号，"
             "压缩成 1–2 个义项（server/server.ts:650-739）。")
    d.bullet("缓存：word_info 命中且合法就直接返回；另有内置小词表作为最快兜底（server/server.ts:741-993）。")

    d.h3("1.5.2 收录")
    d.p("POST /api/wordbook 先规范化、去重，再对缺音标/中译的词以并发 5 的限流补全，"
        "最后在同一个事务里插入 wordbook 与 study_record(action='add')（server/server.ts:1336-1420）。")

    d.h3("1.5.3 复习调度（简化版 SM-2，三档自评）")
    d.p("调度逻辑在 server/server.ts:199-228：", after=60)
    d.table(
        ["自评", "间隔", "ease"],
        [
            ["认识（quality=2）", "1 天 → 3 天 → 上次间隔 × ease", "+0.1，上限 3.0"],
            ["模糊（quality=1）", "上次间隔 × 0.6，至少 1 天", "不变"],
            ["忘记（quality=0）", "重置为 1 天", "−0.2，下限 1.3"],
        ],
        [2400, 4000, 2626],
    )
    d.p("repetitions ≥ 3 置为 mastered。复习队列支持 mode=due（到期）和 mode=wrong"
        "（错词，按 wrong_count DESC）（server/server.ts:1503-1525）。")

    d.h3("1.5.4 测验与统计")
    d.bullet("测验从 wordbook 抽题，支持 choice（英中互译）与 spelling（中文提示 + 首字母）"
             "（server/server.ts:1587）。")
    d.bullet("统计全部用 SQL 聚合：生词总数/掌握率、到期数、今日学习/新增、正确率、连续天数、"
             "近 14 天、错词 Top10（server/server.ts:1716-1821）；热力图走 /api/stats/activity?days=730"
             "（server/server.ts:1825）。")
    d.bullet("每日目标保存在浏览器 localStorage，而不是后端（src/pages/StatsPage.tsx:46-51）。"
             "「每天只能改一次」是前端拿到 /api/time 的北京时间日期后，与 localStorage 里的 "
             "theword:goal-last-change 比对实现的（src/pages/StatsPage.tsx:96-132）。"
             "换浏览器或清缓存后会重置。")

    d.h2("1.6 API 面")
    d.p("server/server.ts 中共有 23 个路由：/api/ocr、/api/extract-text、/api/words（GET/POST）、"
        "/api/recognition（POST/GET）、/api/recognition/words、/api/recognition/:id（GET/DELETE）、"
        "/api/wordbook 系列 6 个、/api/review/queue、/api/review/:id、/api/quiz、/api/quiz/result、"
        "/api/stats、/api/stats/activity、/api/time、/api/health；生产环境另有 SPA 回退路由"
        "（server/server.ts:1890）。")

    d.h2("1.7 构建链路")
    d.bullet("前端：vite build → dist/。")
    d.bullet("桌面后端：esbuild 把 server/server.ts 打成 electron-dist/server.mjs，依赖保持 external"
             "（scripts/build-electron-server.mjs:9-19）。")
    d.bullet("打包：electron-builder 生成 NSIS 安装版与 portable 免安装版（本次已产出 1.0.2）。")
    d.bullet("移动：vite build --mode android → cap sync → Gradle 出 APK。")

    d.h2("1.8 系统边界（答辩时要如实说的）")
    d.bullet("无账号体系，按设备隔离：客户端通过 X-Client-Id 声明设备身份，用户数据表用 owner 列分区，"
             "word_info 作为全局词典缓存共享。桌面版各用本机库；"
             "Web/Android 访问同一服务时数据按设备互不可见。设备标识可伪造，不是安全边界。")
    d.bullet("无自动化测试：package.json 的 scripts 里没有 test 脚本。")
    d.bullet("强依赖第三方：OCR 与翻译依赖百度（需密钥），音标依赖 FreeDict/有道/剑桥的公开接口，"
             "对方改结构或限流会直接影响识别质量。")
    d.bullet("sql.js 整库写盘：每次写操作导出整个数据库，数据量大时写入成本会上升；"
             "这是选型带来的已知取舍，不是代码 bug。")

    d.page_break()

    # ── 第二部分 ──
    d.h1("二、这些都是在云服务器上运行的吗")
    d.p("不是「都」在云服务器上。三端各跑在不同的地方，云上的服务已实测在线。")

    d.h2("2.1 三端分布")
    d.table(
        ["端", "前端", "后端 / 数据", "依赖云服务器？"],
        [
            ["Web 版", "云服务器（Express 托管 dist）", "云服务器上的 Express + SQLite 文件", "是，全部在云上"],
            ["Windows/macOS 桌面版", "本机 Electron 窗口", "本机内置 Express + %APPDATA%\\AsyWL\\data\\word_app.db", "不依赖"],
            ["Android 版", "手机上 Capacitor WebView", "云服务器上的 API 与数据库", "是，数据在云上"],
        ],
        [1900, 2500, 3400, 1226],
        font_size=17,
    )

    d.h2("2.2 已实测的部分")
    d.p("实测时间：2026-11-18。探测 http://8.134.124.64:3001，结果如下：", after=60)
    d.code([
        'GET /api/health  →  HTTP=200  TIME=0.043s',
        '{"status":"ok","timestamp":"2026-11-18T05:57:20.168Z"}',
        "",
        "GET /  →  HTTP=200，返回应用首页 HTML",
        '<title>AsyWL · 忆廿</title>',
        '<script type="module" crossorigin src="/assets/index-Cpc2tDwO.js"></script>',
    ])
    d.p("因此 Web 版此刻确实运行在云服务器上：前端静态文件和 API 由同一个 Express 进程在 3001 端口提供"
        "（生产模式下由 server/server.ts:1886-1893 托管 dist 并处理 SPA 回退）。")

    d.h2("2.3 桌面版不在云上")
    d.p("electron/main.mjs:98-119 的启动流程是：在本机找一个空闲端口 → 设 HOST=127.0.0.1 → "
        "import 打包进安装包的 electron-dist/server.mjs → 窗口加载 http://127.0.0.1:<随机端口>。"
        "数据库固定为 app.getPath('userData')/data/word_app.db，即 %APPDATA%\\AsyWL\\data\\word_app.db。")
    d.p("也就是说，桌面版从启动到存数据全程不经过 8.134.124.64。前端 src/services/config.ts 的 "
        "API_BASE 默认就是相对路径 /api，请求发往自己这个本地服务。")
    d.p("但它仍需要联网才能做两件事：", after=60)
    d.bullet("图片 OCR：server/server.ts:342-355 直接请求百度 aip.baidubce.com，没有本地 OCR 备选。")
    d.bullet("查新词的音标/中译：并行请求 FreeDict / 有道 / 剑桥 / 百度翻译（server/server.ts:506-739）。")
    d.p("断网时，桌面版仍能打开、看历史、复习，但只对内置小词表（server/server.ts:741）"
        "和已缓存进 word_info 的词有效；新图片识别会失败。")

    d.h2("2.4 Android 依赖云")
    d.p("capacitor.config.ts 只打包 dist，.env.android 里写死了 API 地址：", after=60)
    d.code(["VITE_API_BASE=http://8.134.124.64:3001/api"])
    d.p("所以手机端没有本地数据库，所有生词、复习记录都存在云服务器上。服务器不可用时，移动端基本不可用。")

    d.h2("2.5 一个要留意的架构事实")
    d.p("Web 版和 Android 版共用云上同一个数据库进程，但按设备标识（X-Client-Id）隔离："
        "用户数据表带 owner 列，词典缓存 word_info 仍全局共享。"
        "旧数据默认归属 __legacy__，可用 scripts/claim-legacy-owner.mjs 归属到指定设备。"
        "桌面版各用本机库，不受影响。")

    d.h2("2.6 未核实项")
    d.p("⚠️ 未核实：服务器上的实际目录是 deploy.sh 里写的 /data/the-word，数据库按 server/server.ts:27 "
        "的默认相对路径推导应在 /data/the-word/data/word_app.db。这个文件是否存在、大小多少，"
        "没有登录服务器确认。")

    # ── 文档信息 ──
    d.para("", before=300, after=100)
    d.para("— 文档结束 —", align="center", size=18, color="9CA3AF", after=40)
    d.para("本文由项目内脚本 scripts/make-system-doc.py 生成；内容与源码一致，"
           "如需更新请修改脚本后重新生成。", align="center", size=17, color="9CA3AF")

    d.save(os.path.abspath(OUT))
    print("生成成功:", os.path.abspath(OUT))


if __name__ == "__main__":
    build()
