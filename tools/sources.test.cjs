// Deterministic Venera contract tests. Website reachability is checked separately.
const assert = require('node:assert/strict');
const { readFileSync, existsSync } = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const test = require('node:test');
const root = process.env.VENERA_TEST_ROOT || path.join(__dirname, '..');
const model = class { constructor(x) { Object.assign(this, x); } };

function load(file, get = async () => { throw Error('unexpected request'); }, settings = {}, HtmlDocument) {
    const text = readFileSync(path.join(root, file), 'utf8');
    const klass = text.match(/^class (\w+) extends ComicSource/m)[1];
    const context = vm.createContext({
        ComicSource: class { loadSetting(k) { return settings[k] ?? this.settings?.[k]?.default; } },
        Network: { get }, Comic: model, ComicDetails: model, HtmlDocument, console,
    });
    const source = vm.runInContext(`${text}\nnew ${klass}();`, context, { timeout: 2000 });
    return { source, context };
}
const page = body => ({ status: 200, body });
const json = data => page(JSON.stringify({ result: 'ok', ...data }));
const fixture = (body = {}) => class {
    querySelectorAll(selector) { return body[selector] || []; }
    querySelector() { return null; }
    dispose() {}
};

test('indexed source identity and runtime entry points', () => {
    const index = JSON.parse(readFileSync(path.join(root, 'index.json'), 'utf8'));
    for (const item of index) {
        const { source } = load(item.fileName);
        assert.equal(source.key, item.key);
        assert.equal(source.version, item.version);
        assert.equal(typeof source.comic.loadInfo, 'function', `${item.key}: comic.loadInfo`);
        assert.equal(typeof source.comic.loadEp, 'function', `${item.key}: comic.loadEp`);
    }
});

test('baozi follows public chapter links and retains saved chapter indices', async () => {
    const links = [0, 1].map(slot => ({
        text: `第${slot + 1}话`, querySelector: () => null,
        attributes: { href: `/user/page_direct?comic_id=sample&section_slot=0&chapter_slot=${slot}` },
    }));
    const doc = fixture({
        '#chapter-items div.comics-chapters > a': links.slice(0, 1),
        '#chapters_other_list div.comics-chapters > a': links.slice(1),
        '.comic-contain__item': [{ attributes: { 'data-src': 'https://cdn.example.test/scomic/a/1.webp' } }],
    });
    const calls = [];
    const { source } = load('baozi.js', async url => { calls.push(url); return page(''); }, {}, doc);
    const result = await source.comic.loadEp('sample', '1');
    assert.deepEqual(calls, ['https://cn.webmota.com/comic/sample', 'https://cn.webmota.com' + links[1].attributes.href]);
    assert.equal(result.images[0], 'https://cdn.example.test/w640/scomic/a/1.webp');
    await source.comic.loadEp('sample', '0');
    assert.equal(calls.length, 3, 'chapter directory should be reused');
    await source.search.load('A & B#1', null, 1);
    assert.equal(new URL(calls.at(-1)).searchParams.get('q'), 'A & B#1');
});

test('wnacg uses original image queries and ignores unrelated images', async () => {
    const html = `<img src="https://images.example.test/data/ad.webp"><script>var imglist = [
      { url: fast_img_host+\\"//images.example.test/data/01.webp?verify=demo&mode=full\\", caption: \\"[0001]\\" },
      { url: fast_img_host+\\"//images.example.test/data/02.webp?verify=demo2\\", caption: \\"[0002]\\" }
    ];</script>`;
    const { source } = load('wnacg.js', async () => page(html));
    const result = await source.comic.loadEp('123');
    assert.deepEqual(Array.from(result.images), [
        'https://images.example.test/data/01.webp?verify=demo&mode=full',
        'https://images.example.test/data/02.webp?verify=demo2',
    ]);
});

test('wnacg accepts mobile/desktop cards and follows real pagination', async () => {
    const mobile = '<li class="cate-1"><a class="ImgA" href="/photos-index-aid-123.html"><img src="//img.example.test/1.jpg"><span>手机作品</span></a></li>';
    const desktop = '<li class="li gallary_item"><div class="pic_box"><a href="/photos-index-aid-456.html"><img src="//img.example.test/2.jpg"></a></div><div class="title"><a>桌面作品</a></div></li>';
    const calls = [];
    const { source } = load('wnacg.js', async url => {
        calls.push(url);
        if (url.includes('favorite_ranking')) return page(desktop + '<a href="/albums-favorite_ranking-page-4-type-day.html">4</a>');
        return page(mobile + '<a href="/albums-index-page-2.html">2</a>');
    });
    const rank = await source.categoryComics.ranking.load('day', 1);
    assert.equal(rank.comics[0].title, '桌面作品');
    assert.equal(rank.maxPage, 4);
    const latest = await source.categoryComics.load('最新', '/albums.html', [], 2);
    assert.equal(latest.comics[0].title, '手机作品');
    assert.equal(calls[1], 'https://wn09.shop/albums-index-page-2.html');
});

test('mycomic viewMore uses Venera strings and cannot be redirected to a default sort', async () => {
    const requests = [];
    const { source, context } = load('mycomic.js', async url => { requests.push(url); return page(''); }, { country: 'japan' }, fixture());
    context.parseComicList = () => [{ id: 'item', title: '作品' }];
    const parts = await source.explore[0].load();
    assert.ok(parts.some(p => p.viewMore === 'category:最高人气@sort:-views'));
    await source.categoryComics.load('最高人气', 'sort:-views', ['id'], 2);
    const url = new URL(requests.at(-1));
    assert.equal(url.searchParams.get('sort'), '-views');
    assert.equal(url.searchParams.get('filter[country]'), 'japan');
    assert.equal(url.searchParams.get('page'), '2');
});

test('momon uses loadInfo, Venera viewMore, and optional search options', async () => {
    const calls = [];
    const { source } = load('momon.js', async url => { calls.push(url); return page(''); }, {}, fixture());
    source.parseList = () => [{ id: 'fanzine/a', title: '测试' }];
    assert.equal(typeof source.comic.loadInfo, 'function');
    const parts = await source.explore[0].load();
    assert.ok(parts.some(p => p.viewMore === 'category:同人誌@fanzine'));
    await source.search.load('a & b', undefined, 1);
    assert.equal(new URL(calls.at(-1)).searchParams.get('s'), 'a & b');
});

const mdFile = 'mangadex_public.js';
test('mangadex language, Chinese tag display/raw search and image order', { skip: !existsSync(path.join(root, mdFile)) }, async () => {
    const id = 'ab9c0000-1000-2000-3000-aaaaaaaaaaa1';
    const x1 = 'ab9c0000-1000-2000-3000-aaaaaaaaaaa2';
    const x2 = 'ab9c0000-1000-2000-3000-aaaaaaaaaaa3';
    const manga = { id, attributes: { title: { 'zh-hk': '測試' }, tags: [{ attributes: { name: { en: 'Adventure' }, group: 'genre' } }] } };
    const { source } = load(mdFile, async value => {
        const url = new URL(value);
        if (url.pathname.endsWith('/feed')) {
            assert.equal(url.searchParams.get('translatedLanguage[]'), 'zh-hk');
            assert.equal(url.searchParams.get('order[chapter]'), 'asc');
            return json({ total: 2, data: [x1, x2].map((id, i) => ({ id, attributes: { chapter: String(i + 1), pages: 2 } })) });
        }
        if (url.pathname === '/manga/tag') return json({ data: [{ id: x2, attributes: { name: { en: 'Adventure' } } }] });
        if (url.pathname === '/manga') {
            assert.equal(url.searchParams.get('includedTags[]'), x2);
            return json({ data: [manga], total: 1 });
        }
        if (url.pathname.startsWith('/at-home/')) return json({ baseUrl: 'https://example.mangadex.network', chapter: { hash: 'aaaa', dataSaver: ['z.jpg', 'a.jpg'] } });
        return json({ data: manga });
    }, { language: 'zh-hk' });
    const details = await source.comic.loadInfo(id);
    assert.equal(details.title, '測試');
    assert.equal(details.tags.题材[0], '冒险');
    assert.deepEqual(Array.from(details.chapters.keys()), [x1, x2]);
    const tag = source.comic.onClickTag('题材', '冒险');
    assert.equal(tag.keyword, 'tag:Adventure');
    assert.equal((await source.search.load(tag.keyword, null, 1)).comics[0].id, id);
    const result = await source.comic.loadEp(id, x1);
    assert.deepEqual(Array.from(result.images).map(u => u.split('/').at(-1)), ['z.jpg', 'a.jpg']);
});

const pcFile = 'peppercarrot.js';
test('peppercarrot stores chapter order and reads only the requested translated episode', { skip: !existsSync(path.join(root, pcFile)) }, async () => {
    const urls = [];
    const catalog = [2, 1].map(n => `<figure><img src="https://www.peppercarrot.com/cache/e${n}.jpg"><figcaption><a href="https://www.peppercarrot.com/cn/webcomic/ep0${n}_Example.html">第${n}集：测试</a></figcaption></figure>`).join('');
    const { source } = load(pcFile, async url => {
        urls.push(url);
        return page(url.includes('/webcomics/') ? catalog : [2, 1, 1].map(p => `<img src="https://www.peppercarrot.com/0_sources/ep01_Example/low-res/cn_Image_E01P0${p}.jpg">`).join(''));
    });
    const details = await source.comic.loadInfo('main');
    assert.deepEqual(Array.from(details.chapters.keys()), ['ep01_Example', 'ep02_Example']);
    const chapter = await source.comic.loadEp('main', 'ep01_Example');
    assert.equal(urls[1], 'https://www.peppercarrot.com/cn/webcomic/ep01_Example.html');
    assert.deepEqual(Array.from(chapter.images).map(u => u.slice(-7)), ['P01.jpg', 'P02.jpg']);
    assert.equal(source.comic.onClickTag('作品', '小辣椒与萝卜头').keyword, 'Pepper & Carrot');
});
