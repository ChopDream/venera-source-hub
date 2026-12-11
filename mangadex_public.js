class MangaDexPublic extends ComicSource {
    // API reference: https://api.mangadex.org/docs/ (MangaDex API v5 and MangaDex@Home).
    name = "MangaDex";
    key = "mangadex_public";
    version = "1.0.0";
    minAppVersion = "1.5.0";
    url = "https://raw.githubusercontent.com/ChopDream/venera-source-hub/main/mangadex_public.js";

    settings = {
        language: {
            title: "章节语言",
            type: "select",
            options: [
                { value: "zh", text: "简体中文" },
                { value: "zh-hk", text: "繁体中文" },
                { value: "en", text: "英语" },
                { value: "ja", text: "日语" },
                { value: "ko", text: "韩语" },
                { value: "fr", text: "法语" },
                { value: "es", text: "西班牙语" },
                { value: "pt-br", text: "巴西葡萄牙语" },
            ],
            default: "zh",
        },
        imageQuality: {
            title: "图片质量",
            type: "select",
            options: [
                { value: "dataSaver", text: "省流量" },
                { value: "data", text: "原图" },
            ],
            default: "dataSaver",
        },
    };

    zhTags = {
        Action: "动作", Adventure: "冒险", Comedy: "搞笑", Drama: "剧情",
        Fantasy: "奇幻", Historical: "历史", Horror: "恐怖", Mystery: "悬疑",
        Romance: "恋爱", "Sci-Fi": "科幻", "Slice of Life": "日常", Sports: "运动",
        Supernatural: "超自然", Isekai: "异世界", "Martial Arts": "武术", School: "校园",
        Magic: "魔法", Cooking: "美食", Music: "音乐", Detective: "侦探",
        Survival: "生存", Psychological: "心理", Medical: "医疗", "Time Travel": "时空穿越",
        WebComic: "网络漫画", Oneshot: "短篇", "Full Color": "全彩", Villainess: "恶役千金",
    };

    get language() {
        const saved = this.loadSetting("language");
        return this.settings.language.options.some(o => o.value === saved) ? saved : "zh";
    }

    validId(id) {
        return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id || "");
    }

    async api(path, params = []) {
        const query = params.map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`).join("&");
        const res = await Network.get(`https://api.mangadex.org${path}${query ? `?${query}` : ""}`, { Accept: "application/json" });
        if (res.status === 429) throw "MangaDex 请求过于频繁，请稍后再试";
        if (res.status === 403) throw "MangaDex 拒绝了本次请求（HTTP 403）";
        if (res.status === 404) throw "MangaDex 上已没有这项内容";
        if (res.status !== 200) throw `MangaDex 请求失败（HTTP ${res.status}）`;
        let payload;
        try { payload = JSON.parse(res.body); } catch (_) { throw "MangaDex 返回的内容不是有效 JSON"; }
        if (payload.result !== "ok") throw "MangaDex 暂未返回可用数据";
        return payload;
    }

    pickText(table, original) {
        return table?.[this.language] || table?.zh || table?.["zh-hk"] || table?.[original] || table?.en || Object.values(table || {})[0] || "";
    }

    mangaFields(manga) {
        const a = manga.attributes || {};
        const rel = manga.relationships || [];
        const alt = (a.altTitles || []).find(t => t[this.language])?.[this.language];
        const cover = rel.find(x => x.type === "cover_art")?.attributes?.fileName;
        return {
            title: a.title?.[this.language] || alt || this.pickText(a.title, a.originalLanguage) || manga.id,
            subtitle: rel.filter(x => x.type === "author" && x.attributes?.name).map(x => x.attributes.name).join(" / "),
            cover: cover ? `https://uploads.mangadex.org/covers/${manga.id}/${encodeURIComponent(cover)}.256.jpg` : "",
        };
    }

    async tagId(raw) {
        if (!this.tagDirectory) {
            const data = await this.api("/manga/tag");
            this.tagDirectory = new Map((data.data || []).flatMap(item => {
                const name = item.attributes?.name?.en;
                return name && this.validId(item.id) ? [[name.toLowerCase(), item.id]] : [];
            }));
        }
        return this.tagDirectory.get(raw.trim().toLowerCase());
    }

    async list(page, mode, keyword = "", limit = 20) {
        page = Math.max(1, Number(page) || 1);
        const offset = (page - 1) * limit;
        if (offset + limit > 10000) return { comics: [], maxPage: Math.floor(10000 / limit) };
        const params = [
            ["limit", limit], ["offset", offset], ["contentRating[]", "safe"],
            ["availableTranslatedLanguage[]", this.language], ["hasAvailableChapters", "true"],
            ["includes[]", "cover_art"], ["includes[]", "author"],
        ];
        if (mode === "popular") params.push(["order[followedCount]", "desc"]);
        else if (mode === "updated") params.push(["order[latestUploadedChapter]", "desc"]);
        if (mode.startsWith("tag:")) {
            const tagId = await this.tagId(mode.slice(4));
            if (!tagId) return { comics: [], maxPage: 1 };
            params.push(["includedTags[]", tagId]);
        } else if (keyword) {
            params.push(["title", keyword]);
        }
        const data = await this.api("/manga", params);
        const comics = (data.data || []).filter(m => this.validId(m.id)).map(m => new Comic({ id: m.id, ...this.mangaFields(m) }));
        const maxPage = Math.max(1, Math.ceil(Math.min(Number(data.total) || 0, 10000) / limit));
        return { comics, maxPage };
    }

    explore = [{
        title: "MangaDex",
        type: "multiPartPage",
        load: async () => {
            const sections = [];
            for (const [title, mode] of [["近期更新", "updated"], ["关注排行", "popular"]]) {
                const { comics } = await this.list(1, mode, "", 8);
                if (comics.length) sections.push({ title, comics, viewMore: `category:${title}@${mode}` });
            }
            return sections;
        },
    }];

    category = {
        title: "MangaDex",
        parts: [
            { name: "榜单", type: "fixed", categories: ["近期更新", "关注排行"], itemType: "category", categoryParams: ["updated", "popular"] },
            { name: "题材", type: "fixed", categories: Object.values(this.zhTags).slice(0, 12), itemType: "category", categoryParams: Object.keys(this.zhTags).slice(0, 12).map(t => `tag:${t}`) },
        ],
        enableRankingPage: false,
    };

    categoryComics = { load: (category, param, options, page) => this.list(page, param || "updated") };

    search = {
        load: (keyword, options, page) => {
            const q = String(keyword || "").trim();
            if (!q) return { comics: [], maxPage: 1 };
            return q.startsWith("tag:") ? this.list(page, q) : this.list(page, "title", q);
        },
    };

    async chapters(id) {
        const chapters = new Map();
        const numbers = new Set();
        // Feed ordering is server-side; keep unnumbered and special chapters in feed order.
        for (let offset = 0; offset < 10000; offset += 100) {
            const data = await this.api(`/manga/${id}/feed`, [
                ["limit", 100], ["offset", offset], ["translatedLanguage[]", this.language],
                ["includeExternalUrl", 0], ["order[volume]", "asc"], ["order[chapter]", "asc"],
                ["order[publishAt]", "asc"],
            ]);
            const items = data.data || [];
            for (const entry of items) {
                const c = entry.attributes || {};
                if (!this.validId(entry.id) || c.externalUrl || !c.pages || chapters.has(entry.id)) continue;
                const n = c.chapter == null || c.chapter === "" ? null : `${c.volume || ""}:${c.chapter}`;
                if (n && numbers.has(n)) continue;
                if (n) numbers.add(n);
                const prefix = c.chapter == null || c.chapter === "" ? "特别篇" : `第 ${c.chapter} 话`;
                chapters.set(entry.id, c.title ? `${prefix} · ${c.title}` : prefix);
            }
            if (!items.length || offset + 100 >= Number(data.total)) break;
        }
        return chapters;
    }

    comic = {
        loadInfo: async (id) => {
            if (!this.validId(id)) throw "作品编号无效";
            const { data } = await this.api(`/manga/${id}`, [["includes[]", "cover_art"], ["includes[]", "author"]]);
            const chapters = await this.chapters(id);
            if (!chapters.size) throw "当前语言没有站内可读章节，可以在源设置切换章节语言";
            const a = data.attributes || {};
            const genre = (a.tags || []).filter(x => x.attributes?.group === "genre").map(x => x.attributes.name?.en).filter(Boolean);
            return new ComicDetails({
                ...this.mangaFields(data), description: this.pickText(a.description, a.originalLanguage),
                tags: { 题材: genre.map(tag => this.zhTags[tag] || tag) }, chapters,
                url: `https://mangadex.org/title/${id}`,
            });
        },
        loadEp: async (id, epId) => {
            if (!this.validId(epId)) throw "章节编号无效";
            const data = await this.api(`/at-home/server/${epId}`);
            const base = (data.baseUrl || "").replace(/\/$/, "");
            const chapter = data.chapter || {};
            if (!/^https:\/\/(?:[a-z0-9-]+\.)*(?:mangadex\.network|mangadex\.org)$/i.test(base) || !/^[a-f0-9]+$/i.test(chapter.hash || "")) {
                throw "MangaDex 未给出有效的图片服务器地址";
            }
            const economy = this.loadSetting("imageQuality") !== "data" && chapter.dataSaver?.length;
            const files = economy ? chapter.dataSaver : chapter.data;
            if (!Array.isArray(files) || !files.length) throw "该章节暂未提供阅读图片";
            return { images: files.map(f => `${base}/${economy ? "data-saver" : "data"}/${chapter.hash}/${encodeURIComponent(f)}`) };
        },
        onClickTag: (namespace, label) => {
            const raw = Object.keys(this.zhTags).find(k => this.zhTags[k] === label) || label;
            return { action: "search", keyword: `tag:${raw}` };
        },
    };
}
