class Baozi extends ComicSource {
  // 此漫画源的名称
  name = "包子漫画";

  // 唯一标识符
  key = "baozi";

  version = "1.1.8";

  minAppVersion = "1.0.0";

  // 更新链接
  url = "https://raw.githubusercontent.com/ChopDream/venera-source-hub/main/baozi.js";

  settings = {
    language: {
      title: "简繁切换",
      type: "select",
      options: [
        { value: "cn", text: "简体" },
        { value: "tw", text: "繁體" },
      ],
      default: "cn",
    },
    domains: {
      title: "主域名",
      type: "select",
      options: [
        { value: "webmota.com" },
        { value: "kukuc.co" },
        { value: "twmanga.com" },
        { value: "dinnerku.com" },
        { value: "bzmgcn.com" },
        { value: "baozimhcn.com" },
      ],
      default: "webmota.com",
    },
    cdn_domains: {
      title: "图片资源站域名",
      type: "select",
      options: [
        { value: "as-rsa1-usla.baozicdn.com" },
        { value: "ascn-a3.bzcdn.net" },
        { value: "asgb-a3.bzcdn.net" },
        { value: "as.baozimh.com" },
        { value: "s1.baozicdn.com" },
        { value: "", text: "默认" },
      ],
      default: "",
    },
    image_quality: {
      title: "图片质量",
      type: "select",
      options: [
        {
          value: "/w640",
          text: "640p"
        },
        {
          value: "",
          text: "原图"
        }
      ],
      default: "/w640",
    },
  };

  // 动态生成完整域名
  get lang() {
    return this.loadSetting("language") || this.settings.language.default;
  }
  get baseUrl() {
    let domain = this.loadSetting("domains") || this.settings.domains.default;
    return `https://${this.lang}.${domain}`;
  }

  /// 账号
  /// 设置为null禁用账号功能
  chapterLinkCache = new Map();

  async readPage(url, label) {
    const res = await Network.get(url, {});
    if (res.status === 403) throw `${label}：站点拒绝请求（HTTP 403）`;
    if (res.status === 429) throw `${label}：站点请求过于频繁，请稍后再试`;
    if (res.status !== 200) throw `${label}：HTTP ${res.status}`;
    return res.body;
  }

  chapterEntries(doc) {
    let entries = [
      ...doc.querySelectorAll("#chapter-items div.comics-chapters > a"),
      ...doc.querySelectorAll("#chapters_other_list div.comics-chapters > a"),
    ];
    if (!entries.length) {
      entries = [...doc.querySelectorAll("div.comics-chapters > a")];
      const nums = entries.map(e => Number(/^第\s*(\d+(?:\.\d+)?)\s*[话話回]/.exec(e.text.trim())?.[1]));
      if (nums.length > 1 && nums.every((n, i) => Number.isFinite(n) && (i === 0 || n < nums[i - 1]))) entries.reverse();
    }
    return entries.map(e => ({ title: (e.querySelector("div > span")?.text || e.text).trim(), href: e.attributes["href"] || "" }));
  }

  cacheChapters(id, entries) {
    const key = `${this.baseUrl}/${id}`;
    this.chapterLinkCache.delete(key);
    if (this.chapterLinkCache.size >= 8) this.chapterLinkCache.delete(this.chapterLinkCache.keys().next().value);
    const record = { urls: entries.map(e => e.href), time: Date.now() };
    this.chapterLinkCache.set(key, record);
    return record;
  }

  async chapterUrl(id, epId) {
    if (!/^[a-z0-9_-]+$/i.test(id) || !/^\d+$/.test(String(epId))) throw "章节编号无效";
    let record = this.chapterLinkCache.get(`${this.baseUrl}/${id}`);
    if (!record || Date.now() - record.time > 300000 || !record.urls[Number(epId)]) {
      const doc = new HtmlDocument(await this.readPage(`${this.baseUrl}/comic/${id}`, "读取章节目录"));
      try { record = this.cacheChapters(id, this.chapterEntries(doc)); }
      finally { doc.dispose(); }
    }
    let path = record.urls[Number(epId)] || "";
    if (path.startsWith(`${this.baseUrl}/`)) path = path.slice(this.baseUrl.length);
    if (!/^\/(?:user\/page_direct\?|comic\/chapter\/)/.test(path)) throw "未找到该章节的官网阅读链接，请刷新作品详情";
    return this.baseUrl + path;
  }

  readImages(doc) {
    const cdn = this.loadSetting("cdn_domains") || "";
    const quality = this.loadSetting("image_quality") ?? this.settings.image_quality.default;
    const images = new Set();
    for (const node of doc.querySelectorAll(".comic-contain__item")) {
      let url = node.attributes["data-src"] || node.attributes["src"] || "";
      if (url.startsWith("//")) url = "https:" + url;
      if (!/^https:\/\/[^/\s]+\//.test(url)) continue;
      const match = /^https:\/\/([^/\s:]+)(\/[a-z]comic\/[^?#]+)$/.exec(url);
      if (match) url = `https://${cdn || match[1]}${quality}${match[2]}`;
      images.add(url);
    }
    if (!images.size) throw "官网阅读页没有返回图片，请刷新章节后重试";
    return [...images];
  }

  account = {
    /// 登录
    /// 返回任意值表示登录成功
    login: async (account, pwd) => {
      let res = await Network.post(
        `${this.baseUrl}/api/bui/signin`,
        {
          "content-type":
            "multipart/form-data; boundary=----WebKitFormBoundaryFUNUxpOwyUaDop8s",
        },
        '------WebKitFormBoundaryFUNUxpOwyUaDop8s\r\nContent-Disposition: form-data; name="username"\r\n\r\n' +
        account +
        '\r\n------WebKitFormBoundaryFUNUxpOwyUaDop8s\r\nContent-Disposition: form-data; name="password"\r\n\r\n' +
        pwd +
        "\r\n------WebKitFormBoundaryFUNUxpOwyUaDop8s--\r\n"
      );
      if (res.status !== 200) {
        throw "Invalid status code: " + res.status;
      }
      let json = JSON.parse(res.body);
      let token = json.data;
      Network.setCookies(this.baseUrl, [
        new Cookie({
          name: "TSID",
          value: token,
          domain: this.loadSetting("domains") || this.settings.domains.default,
        }),
      ]);
      return "ok";
    },

    // 退出登录时将会调用此函数
    logout: function () {
      Network.deleteCookies(
        this.loadSetting("domains") || this.settings.domains.default
      );
    },

    get registerWebsite() {
      return `${this.baseUrl}/user/signup`;
    },
  };

  /// 解析漫画列表
  parseComic(e) {
    let url = e.querySelector("a").attributes["href"];
    let id = url.split("/").pop();
    let title = e.querySelector("h3").text.trim();
    let cover = e.querySelector("a > amp-img").attributes["src"];
    let tags = e.querySelectorAll("div.tabs > span").map((e) => e.text.trim());
    let description = e.querySelector("small").text.trim();
    return {
      id: id,
      title: title,
      cover: cover,
      tags: tags,
      description: description,
    };
  }

  parseJsonComic(e) {
    return {
      id: e.comic_id,
      title: e.name,
      subTitle: e.author,
      cover: `https://static-tw.baozimh.com/cover/${e.topic_img}?w=285&h=375&q=100`,
      tags: e.type_names,
    };
  }

  /// 探索页面
  /// 一个漫画源可以有多个探索页面
  explore = [
    {
      /// 标题
      /// 标题同时用作标识符, 不能重复
      title: "包子漫画",

      /// singlePageWithMultiPart 或者 multiPageComicList
      type: "singlePageWithMultiPart",

      load: async () => {
        var res = await Network.get(this.baseUrl);
        if (res.status !== 200) {
          throw "Invalid status code: " + res.status;
        }
        let document = new HtmlDocument(res.body);
        let parts = document.querySelectorAll("div.index-recommend-items");
        let result = {};
        for (let part of parts) {
          let title = part.querySelector("div.catalog-title").text.trim();
          let comics = part
            .querySelectorAll("div.comics-card")
            .map((e) => this.parseComic(e));
          if (comics.length > 0) {
            result[title] = comics;
          }
        }
        return result;
      },
    },
  ];

  /// 分类页面
  /// 一个漫画源只能有一个分类页面, 也可以没有, 设置为null禁用分类页面
  category = {
    /// 标题, 同时为标识符, 不能与其他漫画源的分类页面重复
    title: "包子漫画",
    parts: [
      {
        name: "类型",

        // fixed 或者 random
        // random用于分类数量相当多时, 随机显示其中一部分
        type: "fixed",

        // 如果类型为random, 需要提供此字段, 表示同时显示的数量
        // randomNumber: 5,

        categories: [
          "全部",
          "恋爱",
          "纯爱",
          "古风",
          "异能",
          "悬疑",
          "剧情",
          "科幻",
          "奇幻",
          "玄幻",
          "穿越",
          "冒险",
          "推理",
          "武侠",
          "格斗",
          "战争",
          "热血",
          "搞笑",
          "大女主",
          "都市",
          "总裁",
          "后宫",
          "日常",
          "韩漫",
          "少年",
          "其它",
        ],

        // category或者search
        // 如果为category, 点击后将进入分类漫画页面, 使用下方的`categoryComics`加载漫画
        // 如果为search, 将进入搜索页面
        itemType: "category",

        // 若提供, 数量需要和`categories`一致, `categoryComics.load`方法将会收到此参数
        categoryParams: [
          "all",
          "lianai",
          "chunai",
          "gufeng",
          "yineng",
          "xuanyi",
          "juqing",
          "kehuan",
          "qihuan",
          "xuanhuan",
          "chuanyue",
          "mouxian",
          "tuili",
          "wuxia",
          "gedou",
          "zhanzheng",
          "rexie",
          "gaoxiao",
          "danuzhu",
          "dushi",
          "zongcai",
          "hougong",
          "richang",
          "hanman",
          "shaonian",
          "qita",
        ],
      },
    ],
    enableRankingPage: false,
  };

  /// 分类漫画页面, 即点击分类标签后进入的页面
  categoryComics = {
    load: async (category, param, options, page) => {
      let res = await Network.get(
        `${this.baseUrl}/api/bzmhq/amp_comic_list?type=${param}&region=${options[0]}&state=${options[1]}&filter=%2a&page=${page}&limit=36&language=${this.lang}&__amp_source_origin=${this.baseUrl}`
      );
      if (res.status !== 200) {
        throw "Invalid status code: " + res.status;
      }
      let maxPage = null;
      let json = JSON.parse(res.body);
      if (!json.next) {
        maxPage = page;
      }
      return {
        comics: json.items.map((e) => this.parseJsonComic(e)),
        maxPage: maxPage,
      };
    },
    // 提供选项
    optionList: [
      {
        options: ["all-全部", "cn-国漫", "jp-日本", "kr-韩国", "en-欧美"],
      },
      {
        options: ["all-全部", "serial-连载中", "pub-已完结"],
      },
    ],
  };

  /// 搜索
  search = {
    load: async (keyword, options, page) => {
      const query = String(keyword || "").trim();
      if (!query) return { comics: [], maxPage: 1 };
      const document = new HtmlDocument(await this.readPage(`${this.baseUrl}/search?q=${encodeURIComponent(query)}`, "搜索"));
      try {
        const comics = document.querySelectorAll("div.comics-card").map(e => this.parseComic(e));
        return { comics, maxPage: 1 };
      } finally {
        document.dispose();
      }
    },

    // 提供选项
    optionList: [],
  };

  /// 收藏
  favorites = {
    /// 是否为多收藏夹
    multiFolder: false,
    /// 添加或者删除收藏
    addOrDelFavorite: async (comicId, folderId, isAdding) => {
      if (!isAdding) {
        let res = await Network.post(
          `${this.baseUrl}/user/operation_v2?op=del_bookmark&comic_id=${comicId}`
        );
        if (!res.status || res.status >= 400) {
          throw "Invalid status code: " + res.status;
        }
        return "ok";
      } else {
        let res = await Network.post(
          `${this.baseUrl}/user/operation_v2?op=set_bookmark&comic_id=${comicId}&chapter_slot=0`
        );
        if (!res.status || res.status >= 400) {
          throw "Invalid status code: " + res.status;
        }
        return "ok";
      }
    },
    // 加载收藏夹, 仅当multiFolder为true时有效
    // 当comicId不为null时, 需要同时返回包含该漫画的收藏夹
    loadFolders: null,
    /// 加载漫画
    loadComics: async (page, folder) => {
      let res = await Network.get(`${this.baseUrl}/user/my_bookshelf`);
      if (res.status !== 200) {
        throw "Invalid status code: " + res.status;
      }
      let document = new HtmlDocument(res.body);
      function parseComic(e) {
        let title = e.querySelector("h4 > a").text.trim();
        let url = e.querySelector("h4 > a").attributes["href"];
        let id = url.split("/").pop();
        let author = e
          .querySelector("div.info > ul")
          .children[1].text.split("：")[1]
          .trim();
        let description = e
          .querySelector("div.info > ul")
          .children[4].children[0].text.trim();

        return {
          id: id,
          title: title,
          subTitle: author,
          description: description,
          cover: e.querySelector("amp-img").attributes["src"],
        };
      }
      let comics = document
        .querySelectorAll("div.bookshelf-items")
        .map((e) => parseComic(e));
      return {
        comics: comics,
        maxPage: 1,
      };
    },
  };

  /// 单个漫画相关
  comic = {
    // 加载漫画信息
    loadInfo: async (id) => {
      if (!/^[a-z0-9_-]+$/i.test(id)) throw "作品编号无效";
      const url = `${this.baseUrl}/comic/${id}`;
      const doc = new HtmlDocument(await this.readPage(url, "加载详情"));
      try {
        const title = doc.querySelector(".comics-detail__title")?.text?.trim();
        if (!title) throw "详情页未找到作品标题";
        const cover = doc.querySelector("div.l-content > div > div > amp-img")?.attributes?.src ||
          doc.querySelector('meta[property="og:image"]')?.attributes?.content || "";
        const author = doc.querySelector(".comics-detail__author")?.text?.trim();
        const tags = doc.querySelectorAll("div.tag-list > span").map(e => e.text.trim()).filter(Boolean);
        const description = doc.querySelector(".comics-detail__desc")?.text?.trim() || "";
        const entries = this.chapterEntries(doc);
        if (!entries.length) throw "详情页未找到章节";
        this.cacheChapters(id, entries);
        const chapters = new Map(entries.map((entry, index) => [String(index), entry.title]));
        const recommend = [];
        for (const card of doc.querySelectorAll("div.recommend--item")) {
          if (!card.querySelector("div.tag-comic")) continue;
          const id = /^\/comic\/([a-z0-9_-]+)$/i.exec(card.querySelector("a")?.attributes?.href || "")?.[1];
          const title = card.querySelector("span")?.text?.trim();
          const cover = card.querySelector("amp-img")?.attributes?.src;
          if (id && title && cover) recommend.push({ id, title, cover });
        }
        const time = doc.querySelector("div.supporting-text > div > span > em")?.text || "";
        const date = time.match(/(\d{4})年\s*(\d{1,2})月\s*(\d{1,2})日/);
        const updateTime = date ? `${date[1]}-${date[2].padStart(2, "0")}-${date[3].padStart(2, "0")}` : null;
        return new ComicDetails({ title, url, cover, description, tags: { 作者: author ? [author] : [], 标签: tags }, chapters, recommend, updateTime });
      } finally {
        doc.dispose();
      }
    },
    loadEp: async (comicId, epId) => {
      const url = await this.chapterUrl(comicId, epId);
      const doc = new HtmlDocument(await this.readPage(url, "加载章节"));
      try { return { images: this.readImages(doc) }; }
      finally { doc.dispose(); }
    },
  };
}
