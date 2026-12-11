class PepperCarrot extends ComicSource {
    // Pepper&Carrot by David Revoy — https://www.peppercarrot.com/en/license/index.html (CC BY 4.0).
    name = "小辣椒与萝卜头";
    key = "peppercarrot";
    version = "1.0.0";
    minAppVersion = "1.5.0";
    url = "https://raw.githubusercontent.com/ChopDream/venera-source-hub/main/peppercarrot.js";
    base = "https://www.peppercarrot.com";

    settings = {
        language: {
            title: "阅读语言（按官网译本）",
            type: "select",
            options: [
                { value: "cn", text: "简体中文" },
                { value: "en", text: "英语" },
                { value: "fr", text: "法语" },
            ],
            default: "cn",
        },
    };

    series = {
        main: { title: "小辣椒与萝卜头", raw: "Pepper & Carrot", catalog: "peppercarrot", folder: "webcomic" },
        mini: { title: "迷你奇幻剧场", raw: "MiniFantasyTheater", catalog: "miniFantasyTheater", folder: "miniFantasyTheater" },
    };
    catalogCache = new Map();

    get lang() {
        const v = this.loadSetting("language");
        return this.settings.language.options.some(o => o.value === v) ? v : "cn";
    }

    clean(text) {
        const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
        return String(text || "").replace(/<[^>]+>/g, " ").replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code) => {
            if (!code.startsWith("#")) return entities[code] || m;
            const n = /^#x/i.test(code) ? parseInt(code.slice(2), 16) : Number(code.slice(1));
            return n <= 0x10ffff ? String.fromCodePoint(n) : m;
        }).replace(/\s+/g, " ").trim();
    }

    async html(url) {
        const res = await Network.get(url, {});
        if (res.status === 404) throw "官网找不到这一话";
        if (res.status === 429) throw "官网请求过于频繁，请稍后再试";
        if (res.status !== 200) throw `官网请求失败（HTTP ${res.status}）`;
        return res.body;
    }

    bookFromId(id) {
        if (/^ep\d+_[a-z0-9_-]+$/i.test(id || "")) return "main";
        if (/^mini_\d{3,}$/.test(id || "")) return "mini";
        return null;
    }

    catalogUrl(book, lang = this.lang) {
        return `${this.base}/${lang}/webcomics/${this.series[book].catalog}.html`;
    }

    episodeUrl(book, id, lang = this.lang) {
        const slug = book === "mini" ? id.slice(5) : id;
        return `${this.base}/${lang}/${this.series[book].folder}/${slug}.html`;
    }

    parseCatalog(html, book) {
        const pathPattern = book === "mini"
            ? /^https:\/\/www\.peppercarrot\.com\/[a-z-]+\/miniFantasyTheater\/(\d{3,})\.html$/i
            : /^https:\/\/www\.peppercarrot\.com\/[a-z-]+\/webcomic\/(ep(\d+)_[a-z0-9_-]+)\.html$/i;
        const episodes = new Map();
        for (const match of html.matchAll(/<figure\b[^>]*>([\s\S]*?)<\/figure>/gi)) {
            const fig = match[1];
            const link = /<figcaption\b[^>]*>\s*<a\b[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(fig);
            const episode = link && pathPattern.exec(link[1]);
            if (!episode) continue;
            const id = book === "mini" ? `mini_${episode[1]}` : episode[1];
            const cover = /<img\b[^>]*\bsrc="(https:\/\/www\.peppercarrot\.com\/[^"\s]+)"/i.exec(fig)?.[1] || "";
            const title = this.clean(link[2]);
            if (title) episodes.set(id, { id, title, cover, n: Number(episode[2] || episode[1]) });
        }
        if (!episodes.size) throw "官网目录没有返回可识别的章节";
        return Array.from(episodes.values()).sort((a, b) => a.n - b.n);
    }

    async catalog(book) {
        const lang = this.lang;
        const key = `${book}:${lang}`;
        const cached = this.catalogCache.get(key);
        if (cached && Date.now() - cached.time < 300000) return cached.episodes;
        const episodes = this.parseCatalog(await this.html(this.catalogUrl(book, lang)), book);
        this.catalogCache.set(key, { time: Date.now(), episodes });
        return episodes;
    }

    episodesResult(items, page) {
        page = Math.max(1, Number(page) || 1);
        const offset = (page - 1) * 24;
        return { comics: items.slice(offset, offset + 24).map(x => new Comic(x)), maxPage: Math.max(1, Math.ceil(items.length / 24)) };
    }

    seriesCard(book, episodes) {
        return new Comic({ id: book, title: this.series[book].title, cover: episodes[0].cover, subtitle: `David Revoy · ${episodes.length} 话` });
    }

    explore = [{
        title: "小辣椒与萝卜头",
        type: "multiPartPage",
        load: async () => {
            const parts = [];
            for (const book of Object.keys(this.series)) {
                const episodes = await this.catalog(book);
                const title = this.series[book].title;
                const recent = episodes.slice(-5).reverse().map(x => new Comic(x));
                parts.push({ title, comics: [this.seriesCard(book, episodes), ...recent], viewMore: `category:${title}@${book}` });
            }
            return parts;
        },
    }];

    category = {
        title: "小辣椒与萝卜头",
        parts: [{ name: "作品", type: "fixed", categories: ["小辣椒与萝卜头", "迷你奇幻剧场"], itemType: "category", categoryParams: ["main", "mini"] }],
        enableRankingPage: false,
    };

    categoryComics = {
        load: async (category, param, options, page) => {
            if (!Object.prototype.hasOwnProperty.call(this.series, param)) return { comics: [], maxPage: 1 };
            return this.episodesResult(await this.catalog(param), page);
        },
    };

    search = {
        load: async (keyword, options, page) => {
            const normalize = text => String(text || "").toLowerCase().replace(/[\s&]+/g, "");
            const q = normalize(keyword);
            if (!q) return { comics: [], maxPage: 1 };
            const matches = [];
            for (const book of Object.keys(this.series)) {
                const episodes = await this.catalog(book);
                const { title, raw } = this.series[book];
                if (normalize(title).includes(q) || normalize(raw).includes(q)) matches.push(this.seriesCard(book, episodes));
                matches.push(...episodes.filter(ep => normalize(ep.title).includes(q)));
            }
            return this.episodesResult(matches, page);
        },
    };

    imagesFromPage(html, book, id) {
        const files = [];
        const seen = new Set();
        const slug = id.replace(/^mini_/, "");
        for (const match of html.matchAll(/<img\b[^>]*\bsrc="(https:\/\/www\.peppercarrot\.com\/[^"\s]+)"/gi)) {
            const url = match[1];
            let index;
            if (book === "mini" && url.includes("/0_sources/miniFantasyTheater/low-res/")) {
                const panel = /\/(?:[a-z-]+_)?(\d{3,})([a-z]?)_miniFantasyTheater\.(?:jpg|png|webp)$/i.exec(url);
                if (panel && panel[1] === slug) index = panel[2] ? panel[2].charCodeAt(0) : 0;
            } else if (book === "main" && url.includes(`/0_sources/${slug}/low-res/`)) {
                const panel = /_E\d+P(\d+)\.(?:jpg|png|webp)$/i.exec(url);
                if (panel) index = Number(panel[1]);
            }
            if (index != null && !seen.has(index)) {
                seen.add(index);
                files.push({ index, url });
            }
        }
        // The mini comic publishes individual panels and a combined image. Use one format, not both.
        const pages = book === "mini" && files.some(p => p.index > 0) ? files.filter(p => p.index > 0) : files;
        return pages.sort((a, b) => a.index - b.index).map(p => p.url);
    }

    comic = {
        loadInfo: async (id) => {
            const isSeries = Object.prototype.hasOwnProperty.call(this.series, id);
            const book = isSeries ? id : this.bookFromId(id);
            if (!book) throw "作品编号无效";
            const episodes = await this.catalog(book);
            const item = isSeries ? this.seriesCard(book, episodes) : episodes.find(e => e.id === id);
            if (!item) throw "官网目录没有找到这一话";
            const chapters = isSeries ? new Map(episodes.map(e => [e.id, e.title])) : null;
            return new ComicDetails({
                title: item.title, cover: item.cover, subtitle: "David Revoy",
                description: "作者官网 · CC BY 4.0。未翻译的章节按官网显示原文。",
                tags: { 作品: [this.series[book].title] }, chapters,
                url: isSeries ? this.catalogUrl(book) : this.episodeUrl(book, id),
            });
        },
        loadEp: async (comicId, epId) => {
            const id = Object.prototype.hasOwnProperty.call(this.series, comicId) ? epId : comicId;
            const book = this.bookFromId(id);
            if (!book || (this.series[comicId] && comicId !== book)) throw "章节编号无效";
            const images = this.imagesFromPage(await this.html(this.episodeUrl(book, id)), book, id);
            if (!images.length) throw "官网没有返回这一话的阅读图片";
            return { images };
        },
        onClickTag: (namespace, tag) => {
            const book = Object.values(this.series).find(s => s.title === tag);
            return { action: "search", keyword: book ? book.raw : tag };
        },
    };
}
