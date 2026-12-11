class Wnacg extends ComicSource {
    // Note: The fields which are marked as [Optional] should be removed if not used

    // name of the source
    name = "紳士漫畫"

    // unique id of the source
    key = "wnacg"

    version = "1.0.11"

    minAppVersion = "1.0.0"

    // update url
    url = "https://raw.githubusercontent.com/ChopDream/venera-source-hub/main/wnacg.js"

    static domains = [];

    get baseUrl() {
        const selection = Number(this.loadSetting("domainSelection") || 0);
        const custom = (this.loadSetting("domain0") || "").trim() || "wn09.shop";
        const domain = selection > 0 ? (Wnacg.domains[selection - 1] || custom) : custom;
        if (!/^[a-z0-9]+(?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i.test(domain)) {
            throw "域名格式错误，请检查源设置中的自定义域名";
        }
        return `https://${domain}`;
    }

    overwriteDomains(domains) {
        if (domains.length != 0) Wnacg.domains = domains
    }

    // [Optional] account related
    account = {
        /**
         * login, return any value to indicate success
         * @param account {string}
         * @param pwd {string}
         * @returns {Promise<any>}
         */
        login: async (account, pwd) => {
            let res = await Network.post(
                `${this.baseUrl}/users-check_login.html`,
                {
                    'content-type': 'application/x-www-form-urlencoded'
                },
                `login_name=${encodeURIComponent(account)}&login_pass=${encodeURIComponent(pwd)}`
            )
            if (res.status !== 200) {
                throw 'Login failed'
            }
            let json = JSON.parse(res.body)
            if (json['html'].includes('登錄成功')) {
                return 'ok'
            }
            throw 'Login failed'
        },

        /**
         * logout function, clear account related data
         */
        logout: () => {
            Network.deleteCookies(this.baseUrl)
        },

        // {string?} - register url
        registerWebsite: null
    }

    async init() {
        if (this.loadSetting('refreshDomainsOnStart')) await this.refreshDomains(false)
    }

    /**
     * 刷新域名列表
     * @param showConfirmDialog {boolean}
     */
    async refreshDomains(showConfirmDialog) {
        let url = "https://wn01.link/"
        let title = ""
        let message = ""
        let domains = []

        try {
            let res = await fetch(url)
            if (res.status == 200) {
                let html = await res.text()
                let document = new HtmlDocument(html)
                // 提取所有链接
                let links = document.querySelectorAll("a[href]")
                let seenDomains = new Set()

                for (let link of links) {
                    let href = link.attributes["href"]
                    if (!href) continue

                    // 提取域名（支持 http:// 和 https://）
                    let match = href.match(/^https?:\/\/([^\/]+)/)
                    if (match) {
                        let domain = match[1]
                        // 只提取有效的域名，排除 wn01.link 自身和其他无关链接
                        if (domain &&
                            domain.includes(".") &&
                            !domain.includes("wn01.link") &&
                            !domain.includes("google.cn") &&
                            !domain.includes("cdn-cgi") &&
                            !seenDomains.has(domain)) {
                            domains.push(domain)
                            seenDomains.add(domain)
                        }
                    }
                }
                document.dispose()

                if (domains.length > 0) {
                    title = "Update Success"
                    message = "Fetched: \n\n"
                }
            }
        } catch (e) {
            // 获取失败，使用自定义域名
        }

        if (domains.length == 0) {
            title = "Update Failed"
            message = "Using Custom: \n\n"
            domains = Wnacg.domains
        }

        for (let i = 0; i < domains.length; i++) {
            message = message + `URL ${i + 1}: ${domains[i]}\n`
        }
        message = message + `\n Total: ${domains.length} URLs\n\n Re-enter page to refresh`

        if (showConfirmDialog) {
            UI.showDialog(
                title,
                message,
                [
                    {
                        text: "取消",
                        callback: () => { }
                    },
                    {
                        text: "应用",
                        callback: () => this.overwriteDomains(domains)
                    }
                ]
            )
        } else {
            this.overwriteDomains(domains)
        }
    }

    cleanText(html) {
        return (html || "")
            .replace(/<[^>]+>/g, " ")
            .replace(/&amp;/g, "&")
            .replace(/&#0*39;|&apos;/g, "'")
            .replace(/&quot;/g, '"')
            .replace(/&lt;/g, "<")
            .replace(/&gt;/g, ">")
            .replace(/&nbsp;/g, " ")
            .replace(/\s+/g, " ")
            .trim();
    }

    normalizeCover(url) {
        let cover = (url || "").trim();
        cover = cover.replace(/^(?:https:)?\/{2,}/, "https://");
        if (cover.startsWith("/")) return this.baseUrl + cover;
        return /^https:\/\/[^/\s]+\//.test(cover) ? cover : "";
    }

    // 站点改版后的列表单元：<li class="cate-N"> 内包含 a.ImgA、a.txtA、span.info
    parseListItem(block) {
        const link = /href="([^"]*photos-index(?:-page-1)?-aid-\d+\.html)"/.exec(block);
        if (!link) return null;
        const id = /-aid-(\d+)\.html/.exec(link[1])[1];
        const image = /<img[^>]+src="([^"]+)"/.exec(block);
        const titleMatch =
            /<a class="txtA[^"]*"[^>]*>([\s\S]*?)<\/a>/.exec(block) ||
            /<a class="ImgA[^"]*"[\s\S]*?<span[^>]*>([\s\S]*?)<\/span>/.exec(block) ||
            /<div class="title"[^>]*>\s*<a[^>]*>([\s\S]*?)<\/a>/.exec(block);
        const infoMatch = /<span class="info">([\s\S]*?)<\/span>/.exec(block) ||
            /<div class="info_col">([\s\S]*?)<\/div>/.exec(block);
        return new Comic({
            id: id,
            title: titleMatch ? this.cleanText(titleMatch[1]) : id,
            cover: image ? this.normalizeCover(image[1]) : "",
            description: infoMatch ? this.cleanText(infoMatch[1]) : "",
        });
    }

    parseListBody(body) {
        const comics = [];
        const seen = new Set();
        for (const item of body.matchAll(/<li\b[^>]*>[\s\S]*?<\/li\s*>/gi)) {
            const comic = this.parseListItem(item[0]);
            if (!comic || seen.has(comic.id)) continue;
            seen.add(comic.id);
            comics.push(comic);
        }
        return comics;
    }

    maxPageFromBody(body, pattern, page = 1) {
        let maxPage = page;
        for (const match of body.matchAll(pattern)) {
            const n = Number(match[1]);
            if (Number.isSafeInteger(n) && n > maxPage) maxPage = n;
        }
        return maxPage;
    }

    // 只读取阅读页公开给出的 imglist，按原顺序保留完整 URL（含查询串）。
    extractImages(body) {
        const block = /\bvar\s+imglist\s*=\s*\[([^]*?)\]\s*;/.exec(body);
        if (!block) return [];
        const content = block[1].replace(/\\"/g, '"').replace(/\\\//g, '/');
        const pattern = /\burl\s*:\s*(?:fast_img_host\s*\+\s*)?(['"])((?:https:)?\/{2,}[^\s"'\\]+)\1/g;
        const list = new Set();
        for (const match of content.matchAll(pattern)) {
            const url = this.normalizeCover(match[2].replace(/&amp;/g, "&"));
            if (/^https:\/\/[^/\s]+\/data\/[^?#]+\.(?:webp|jpe?g|png|gif|avif)(?:[?#]|$)/i.test(url)) {
                list.add(url);
            }
        }
        return Array.from(list);
    }

    async fetchPage(url, feature) {
        const res = await Network.get(url, {});
        if (res.status === 403) throw `${feature}：站点拒绝请求（HTTP 403）`;
        if (res.status === 429) throw `${feature}：站点请求过于频繁，请稍后再试`;
        if (res.status !== 200) throw `${feature}：HTTP ${res.status}`;
        return res.body;
    }

    async galleryImages(id) {
        if (!/^\d+$/.test(String(id))) throw "作品编号无效";
        const url = `${this.baseUrl}/photos-gallery-aid-${id}.html`;
        const images = this.extractImages(await this.fetchPage(url, "读取图片"));
        if (!images.length) throw "未找到阅读图片，请刷新作品详情后重试";
        return images;
    }

    categoryPath(param, page) {
        const path = param || "/albums.html";
        const match = /^\/albums(?:-index)?((?:-[a-z_]+-[^/?#]+)*)\.html$/i.exec(path);
        if (!match) throw "分类地址无效";
        return page > 1 ? `/albums-index-page-${page}${match[1]}.html` : path;
    }

    sectionLink(body) {
        const match = /href="\/?(albums(?:-index)?(?:-cate-\d+)?\.html)"/.exec(body);
        return match ? "/" + match[1] : null;
    }

    exploreParts(body) {
        const mobileParts = body.split(/<div\b[^>]*class="imgBox"[^>]*>/i).slice(1);
        const mobile = mobileParts.length > 0;
        const sections = mobile ? mobileParts : body.split(/<div\b[^>]*class="title_sort"[^>]*>/i).slice(1);
        const result = [];
        for (const section of sections) {
            const titleMatch = mobile
                ? /<span class="Title">([\s\S]*?)<\/span>/.exec(section)
                : /<div class="title_h2">([\s\S]*?)<\/div>/.exec(section);
            if (!titleMatch) continue;
            const title = this.cleanText(titleMatch[1]);
            const comics = this.parseListBody(section).slice(0, 9);
            if (!title || comics.length === 0) continue;
            const param = this.sectionLink(section);
            result.push({ title, comics, ...(param ? { viewMore: `category:${title}@${param}` } : {}) });
        }
        if (!result.length) throw "页面结构已变化：未找到发现页分区";
        return result;
    }

    desktopDetails(body) {
        const doc = new HtmlDocument(body);
        try {
            const title = doc.querySelector("div.userwrap > h2")?.text?.trim();
            if (!title) throw "未找到作品详情，请检查站点是否仍有该作品";
            const cover = doc.querySelector("div.asTBcell.uwthumb img")?.attributes?.src;
            const labels = doc.querySelectorAll("div.asTBcell.uwconn > label");
            const pages = labels[1]?.text?.split(/[：:]/).slice(1).join(":").trim();
            const category = labels[0]?.text?.split(/[：:]/).slice(1).join(":").trim();
            const tagList = doc.querySelectorAll("a.tagshow").map(e => e.text.trim()).filter(Boolean);
            const tags = {};
            if (pages) tags["页数"] = [pages];
            if (category) tags["分类"] = [category];
            if (tagList.length) tags["标签"] = tagList;
            return new ComicDetails({ title, cover: this.normalizeCover(cover), tags,
                description: doc.querySelector("div.asTBcell.uwconn > p")?.text?.trim() || "",
                uploader: doc.querySelector("div.asTBcell.uwuinfo > a > p")?.text?.trim() || "",
            });
        } finally {
            doc.dispose();
        }
    }

    // explore page list
    explore = [
        {
            // title of the page.
            // title is used to identify the page, it should be unique
            title: "紳士漫畫",

            /// multiPartPage or multiPageComicList or mixed
            type: "multiPartPage",

            /**
             * load function
             * @param page {number | null} - page number, null for `singlePageWithMultiPart` type
             * @returns {{}}
             * - for `multiPartPage` type, return [{title: string, comics: Comic[], viewMore: string?}]
             * - for `multiPageComicList` type, for each page(1-based), return {comics: Comic[], maxPage: number}
             * - for `mixed` type, use param `page` as index. for each index(0-based), return {data: [], maxPage: number?}, data is an array contains Comic[] or {title: string, comics: Comic[], viewMore: string?}
             */
            load: async () => this.exploreParts(await this.fetchPage(this.baseUrl, "加载发现页")),
        }
    ]

    // categories
    category = {
        /// title of the category page, used to identify the page, it should be unique
        title: "紳士漫畫",
        parts: [
            {
                // title of the part
                name: "最新",

                // fixed or random
                // if random, need to provide `randomNumber` field, which indicates the number of comics to display at the same time
                type: "fixed",

                // number of comics to display at the same time
                // randomNumber: 5,

                categories: ["最新"],

                // category or search
                // if `category`, use categoryComics.load to load comics
                // if `search`, use search.load to load comics
                itemType: "category",

                // [Optional] {string[]?} must have same length as categories, used to provide loading param for each category
                categoryParams: ["/albums.html"],

                // [Optional] {string} cannot be used with `categoryParams`, set all category params to this value
                groupParam: null,
            },
            {
                // title of the part
                name: "同人誌",

                // fixed or random
                // if random, need to provide `randomNumber` field, which indicates the number of comics to display at the same time
                type: "fixed",

                // number of comics to display at the same time
                // randomNumber: 5,

                categories: ["同人誌", "汉化", "日语", "英语", "CG畫集", "3D漫畫", "寫真Cosplay"],

                // category or search
                // if `category`, use categoryComics.load to load comics
                // if `search`, use search.load to load comics
                itemType: "category",

                // [Optional] {string[]?} must have same length as categories, used to provide loading param for each category
                categoryParams: [
                    "/albums-index-cate-5.html",
                    "/albums-index-cate-1.html",
                    "/albums-index-cate-12.html",
                    "/albums-index-cate-16.html",
                    "/albums-index-cate-2.html",
                    "/albums-index-cate-22.html",
                    "/albums-index-cate-3.html",
                ],

                // [Optional] {string} cannot be used with `categoryParams`, set all category params to this value
                groupParam: null,
            },
            {
                // title of the part
                name: "單行本",

                // fixed or random
                // if random, need to provide `randomNumber` field, which indicates the number of comics to display at the same time
                type: "fixed",

                // number of comics to display at the same time
                // randomNumber: 5,

                categories: ["單行本", "汉化", "日语", "英语",],

                // category or search
                // if `category`, use categoryComics.load to load comics
                // if `search`, use search.load to load comics
                itemType: "category",

                // [Optional] {string[]?} must have same length as categories, used to provide loading param for each category
                categoryParams: [
                    "/albums-index-cate-6.html",
                    "/albums-index-cate-9.html",
                    "/albums-index-cate-13.html",
                    "/albums-index-cate-17.html",
                ],

                // [Optional] {string} cannot be used with `categoryParams`, set all category params to this value
                groupParam: null,
            },
            {
                // title of the part
                name: "雜誌短篇",

                // fixed or random
                // if random, need to provide `randomNumber` field, which indicates the number of comics to display at the same time
                type: "fixed",

                // number of comics to display at the same time
                // randomNumber: 5,

                categories: ["雜誌短篇", "汉化", "日语", "英语",],

                // category or search
                // if `category`, use categoryComics.load to load comics
                // if `search`, use search.load to load comics
                itemType: "category",

                // [Optional] {string[]?} must have same length as categories, used to provide loading param for each category
                categoryParams: [
                    "/albums-index-cate-7.html",
                    "/albums-index-cate-10.html",
                    "/albums-index-cate-14.html",
                    "/albums-index-cate-18.html",
                ],

                // [Optional] {string} cannot be used with `categoryParams`, set all category params to this value
                groupParam: null,
            },
            {
                // title of the part
                name: "韓漫",

                // fixed or random
                // if random, need to provide `randomNumber` field, which indicates the number of comics to display at the same time
                type: "fixed",

                // number of comics to display at the same time
                // randomNumber: 5,

                categories: ["韓漫", "漢化", "生肉",],

                // category or search
                // if `category`, use categoryComics.load to load comics
                // if `search`, use search.load to load comics
                itemType: "category",

                // [Optional] {string[]?} must have same length as categories, used to provide loading param for each category
                categoryParams: [
                    "/albums-index-cate-19.html",
                    "/albums-index-cate-20.html",
                    "/albums-index-cate-21.html",
                ],

                // [Optional] {string} cannot be used with `categoryParams`, set all category params to this value
                groupParam: null,
            },
        ],
        // enable ranking page
        enableRankingPage: true,
    }

    /// category comic loading related
    categoryComics = {
        /**
         * load comics of a category
         * @param category {string} - category name
         * @param param {string?} - category param
         * @param options {string[]} - options from optionList
         * @param page {number} - page number
         * @returns {Promise<{comics: Comic[], maxPage: number}>}
         */
        load: async (category, param, options, page = 1) => {
            page = Math.max(1, Number(page) || 1);
            const url = this.baseUrl + this.categoryPath(param, page);
            const body = await this.fetchPage(url, "加载分类");
            return {
                comics: this.parseListBody(body),
                maxPage: this.maxPageFromBody(body, /albums-index-page-(\d+)(?:-|\.html)/g, page),
            };
        },
        ranking: {
            options: [
                "day-日榜",
                "week-周榜",
                "month-月榜",
            ],
            load: async (option, page = 1) => {
                page = Math.max(1, Number(page) || 1);
                const period = ["day", "week", "month"].includes(option) ? option : "day";
                const path = `/albums-favorite_ranking${page > 1 ? `-page-${page}` : ""}-type-${period}.html`;
                const body = await this.fetchPage(this.baseUrl + path, "加载排行榜");
                return {
                    comics: this.parseListBody(body),
                    maxPage: this.maxPageFromBody(body, /albums-favorite_ranking-page-(\d+)(?:-|\.html)/g, page),
                };
            }
        }
    }

    /// search related
    search = {
        /**
         * load search result
         * @param keyword {string}
         * @param options {string[]} - options from optionList
         * @param page {number}
         * @returns {Promise<{comics: Comic[], maxPage: number}>}
         */
        load: async (keyword, options, page = 1) => {
            const query = String(keyword || "").trim();
            if (!query) return { comics: [], maxPage: 1 };
            page = Math.max(1, Number(page) || 1);
            const url = `${this.baseUrl}/search/?q=${encodeURIComponent(query)}&f=_all&s=create_time_DESC&syn=yes${page > 1 ? `&p=${page}` : ""}`;
            const body = await this.fetchPage(url, "搜索");
            return {
                comics: this.parseListBody(body),
                maxPage: this.maxPageFromBody(body, /[?&](?:amp;)?p=(\d+)/g, page),
            };
        },
    }

    // favorite related
    favorites = {
        // whether support multi folders
        multiFolder: true,
        isOldToNewSort: true,
        /**
         * add or delete favorite.
         * throw `Login expired` to indicate login expired, App will automatically re-login and re-add/delete favorite
         * @param comicId {string}
         * @param folderId {string}
         * @param isAdding {boolean} - true for add, false for delete
         * @param favoriteId {string?} - [Comic.favoriteId]
         * @returns {Promise<any>} - return any value to indicate success
         */
        addOrDelFavorite: async (comicId, folderId, isAdding, favoriteId) => {
            if (!isAdding) {
                let res = await Network.get(`${this.baseUrl}/users-fav_del-id-${favoriteId}.html?ajax=true&_t=${randomDouble(0, 1)}`, {})
                if (res.status !== 200) {
                    throw 'Delete failed'
                }
            } else {
                let res = await Network.post(`${this.baseUrl}/users-save_fav-id-${comicId}.html`, {
                    'content-type': 'application/x-www-form-urlencoded'
                }, `favc_id=${folderId}`)
                if (res.status !== 200) {
                    throw 'Delete failed'
                }
            }
            return 'ok'
        },
        /**
         * load favorite folders.
         * throw `Login expired` to indicate login expired, App will automatically re-login retry.
         * if comicId is not null, return favorite folders which contains the comic.
         * @param comicId {string?}
         * @returns {Promise<{folders: {[p: string]: string}, favorited: string[]}>} - `folders` is a map of folder id to folder name, `favorited` is a list of folder id which contains the comic
         */
        loadFolders: async (comicId) => {
            let res = await Network.get(`${this.baseUrl}/users-addfav-id-210814.html`, {})
            if (res.status !== 200) {
                throw 'Load failed'
            }
            let document = new HtmlDocument(res.body)
            let data = {}
            document.querySelectorAll("option").forEach((option => {
                if (option.attributes["value"] === "") return
                data[option.attributes["value"]] = option.text
            }))
            return {
                folders: data,
                favorited: []
            }
        },
        /**
         * add a folder
         * @param name {string}
         * @returns {Promise<any>} - return any value to indicate success
         */
        addFolder: async (name) => {
            let res = await Network.post(`${this.baseUrl}/users-favc_save-id.html`, {
                'content-type': 'application/x-www-form-urlencoded'
            }, `favc_name=${encodeURIComponent(name)}`)
            if (res.status !== 200) {
                throw 'Add failed'
            }
            return 'ok'
        },
        /**
         * delete a folder
         * @param folderId {string}
         * @returns {Promise<void>} - return any value to indicate success
         */
        deleteFolder: async (folderId) => {
            let res = await Network.get(`${this.baseUrl}/users-favclass_del-id-${folderId}.html?ajax=true&_t=${randomDouble()}`, {})
            if (res.status !== 200) {
                throw 'Delete failed'
            }
            return 'ok'
        },
        /**
         * load comics in a folder
         * throw `Login expired` to indicate login expired, App will automatically re-login retry.
         * @param page {number}
         * @param folder {string?} - folder id, null for non-multi-folder
         * @returns {Promise<{comics: Comic[], maxPage: number}>}
         */
        loadComics: async (page, folder) => {
            let url = `${this.baseUrl}/users-users_fav-page-${page}-c-${folder}.html.html`
            let res = await Network.get(url, {})
            if (res.status !== 200) {
                throw `Invalid Status Code ${res.status}`
            }
            let document = new HtmlDocument(res.body)
            let comicBlocks = document.querySelectorAll("div.asTB")
            let comics = comicBlocks.map((comic) => {
                let cover = comic.querySelector("div.asTBcell.thumb > div > img").attributes["src"]
                cover = 'https:' + cover
                let time = comic.querySelector("div.box_cel.u_listcon > p.l_catg > span").text.replaceAll("創建時間：", "")
                let name = comic.querySelector("div.box_cel.u_listcon > p.l_title > a").text;
                let link = comic.querySelector("div.box_cel.u_listcon > p.l_title > a").attributes["href"];
                let id = RegExp("(?<=-aid-)[0-9]+").exec(link)[0];
                let info = comic.querySelector("div.box_cel.u_listcon > p.l_detla").text;
                let pages = Number(RegExp("(?<=頁數：)[0-9]+").exec(info)[0])
                let delUrl = comic.querySelector("div.box_cel.u_listcon > p.alopt > a").attributes["onclick"];
                let favoriteId = RegExp("(?<=del-id-)[0-9]+").exec(delUrl)[0];
                return new Comic({
                    id: id,
                    title: name,
                    subtitle: time,
                    cover: cover,
                    pages: pages,
                    favoriteId: favoriteId,
                })
            })
            let pages = 1
            let pagesLink = document.querySelectorAll("div.f_left.paginator > a")
            if (pagesLink.length > 0) {
                pages = Number(pagesLink[pagesLink.length - 1].text)
            }
            document.dispose()
            return {
                comics: comics,
                maxPage: pages,
            }
        }
    }

    /// single comic related
    comic = {
        /**
         * load comic info
         * @param id {string}
         * @returns {Promise<ComicDetails>}
         */
        loadInfo: async (id) => {
            if (!/^\d+$/.test(String(id))) throw "作品编号无效";
            const body = await this.fetchPage(`${this.baseUrl}/photos-index-page-1-aid-${id}.html`, "加载详情");
            const titleMatch = /id="comicName">([\s\S]*?)<\/div>/.exec(body)
            if (!titleMatch) return this.desktopDetails(body);
            const coverMatch = /id="Cover"[\s\S]{0,600}?<img[^>]+src="([^"]+)"/.exec(body)
            const authorMatch = /class="pd introName"[^>]*>([\s\S]*?)<\/a>/.exec(body)
            const categoryMatch = /class="pd" href="[^"]*albums-index-cate-[^"]*"[^>]*>([\s\S]*?)<\/a>/.exec(body)
            const dateMatch = /class="date">([\s\S]*?)<\/span>/.exec(body)
            const descMatch = /class="dv-desc-text"[^>]*>([\s\S]*?)<\/div>/.exec(body)
            const tags = new Map()
            const tagList = []
            for (const match of body.matchAll(/class="dv-tag"[^>]*>([\s\S]*?)<\/a>/g)) {
                tagList.push(this.cleanText(match[1]))
            }
            const pageText = dateMatch ? this.cleanText(dateMatch[1]) : ""
            const pages = pageText.split("·")[0].trim()
            if (pages) tags.set("頁數", [pages])
            if (categoryMatch) tags.set("分類", [this.cleanText(categoryMatch[1])])
            if (tagList.length > 0) tags.set("標籤", tagList)
            return new ComicDetails({
                id: id,
                title: this.cleanText(titleMatch[1]),
                cover: coverMatch ? this.normalizeCover(coverMatch[1]) : "",
                pages: pages,
                tags: tags,
                description: descMatch ? this.cleanText(descMatch[1]) : "",
                uploader: authorMatch ? this.cleanText(authorMatch[1]) : "",
            })
        },

        loadThumbnails: async (id, next) => {
            if (next) return { thumbnails: [], next: null };
            return { thumbnails: await this.galleryImages(id), next: null };
        },

        loadEp: async (comicId) => ({ images: await this.galleryImages(comicId) }),

        onClickTag: (namespace, tag) => {
            return {
                action: 'search',
                keyword: tag,
            }
        },
    }

    get settings() {
        // 动态生成选项，总是保留 Custom Domain (0)，然后根据 Wnacg.domains 数量添加选项
        let domainOptions = [{ value: '0', text: "自定义域名" }]
        for (let i = 0; i < Wnacg.domains.length; i++) {
            domainOptions.push({
                value: String(i + 1),
                text: Wnacg.domains[i]
            })
        }

        return {
            refreshDomains: {
                title: "刷新域名列表",
                type: "callback",
                buttonText: "刷新",
                callback: () => this.refreshDomains(true)
            },
            refreshDomainsOnStart: {
                title: "启动时刷新域名列表",
                type: "switch",
                default: true,
            },
            domainSelection: {
                title: "域名选择",
                type: "select",
                options: domainOptions,
                default: "0",
            },
            domain0: {
                title: "自定义域名",
                type: "input",
                validator: String.raw`^(?!:\/\/)(?=.{1,253})([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,}$`,
                default: 'wn09.shop',
            },
        }
    }

    translation = {
        'zh_CN': {
            'Refresh Domain List': '刷新域名列表',
            'Refresh': '刷新',
            'Refresh Domain List on Startup': '启动时刷新域名列表',
            'Domain Selection': '域名选择',
            'Custom Domain': '自定义域名',
            'Custom domain is not set': '未设置自定义域名',
            'Selected domain is unavailable': '所选域名不可用，请先刷新域名列表',
            'Day': '日',
            'Week': '周',
            'Month': '月',
        },
        'zh_TW': {
            'Refresh Domain List': '刷新域名列表',
            'Refresh': '刷新',
            'Refresh Domain List on Startup': '啟動時刷新域名列表',
            'Domain Selection': '域名選擇',
            'Custom Domain': '自定義域名',
            'Custom domain is not set': '未設置自定義域名',
            'Selected domain is unavailable': '所選域名不可用，請先刷新域名列表',
            'Day': '日',
            'Week': '周',
            'Month': '月',
        },
    }
}
