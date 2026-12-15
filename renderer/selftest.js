// PaperWeave 自测驱动：在渲染进程中以真实用户操作路径跑完整场景
import { getLang } from './i18n.js';

export async function runSelftest(ctx) {
  const { bridge, state, openReader, showView, refreshData, renderLibrary, refsOf, citesOf } = ctx;
  const results = [];
  const check = (name, cond, detail = '') => {
    results.push({ name, pass: !!cond, detail: String(detail).slice(0, 300) });
    console.log((cond ? 'PASS' : 'FAIL') + ' | ' + name + (detail ? ' | ' + detail : ''));
  };
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  const waitFor = async (fn, timeout = 10000) => {
    const deadline = Date.now() + timeout;
    let value;
    do {
      value = await fn();
      if (value) return value;
      await sleep(100);
    } while (Date.now() < deadline);
    return value;
  };
  const takeReadmeShot = async name => {
    const previousTheme = document.documentElement.dataset.theme || 'dark';
    const previousLang = getLang();
    window.__pg.applyTheme('light');
    await sleep(180);
    await bridge['selftestShot'](name);
    window.__pg.applyLanguage('en');
    await sleep(180);
    await bridge['selftestShot'](name + '-en');
    window.__pg.applyLanguage(previousLang);
    window.__pg.applyTheme(previousTheme);
    await sleep(120);
  };

  try {
    // ---------- 1. 批量导入示例论文 ----------
    const sampleDir = await bridge.selftestSampleDir();
    check('自测样例目录可用', !!sampleDir, sampleDir || '');
    const files = ['attention.pdf', 'bert.pdf', 'gpt.pdf', 's2s.pdf', 'resnet.pdf', 'vit.pdf'];
    const paths = files.map(f => sampleDir + '/' + f);
    const imp = await bridge.importPaths(paths);
    const okCount = imp.results.filter(r => !r.error && !r.duplicate).length;
    check('批量导入 6 篇 PDF', okCount === 6, `ok=${okCount} results=${JSON.stringify(imp.results.map(r => r.error || (r.paper && r.paper.title) || 'dup'))}`);

    await refreshData();
    check('论文库列表为 6 篇', state.papers.length === 6, 'count=' + state.papers.length);
    renderLibrary();
    await sleep(400);
    const startupAppRect = document.querySelector('#app').getBoundingClientRect();
    const startupTopbarRect = document.querySelector('#topbar').getBoundingClientRect();
    check('启动时顶栏完整显示且未被视口裁切', startupAppRect.top === 0 && startupTopbarRect.top === 0 && startupTopbarRect.bottom <= window.innerHeight,
      `app=${startupAppRect.top},${startupAppRect.bottom} topbar=${startupTopbarRect.top},${startupTopbarRect.bottom} viewport=${window.innerHeight} scroll=${window.scrollY}`);
    check('批量与导入归属论文库工具栏', document.querySelector('#btnBulkMode').parentElement.id === 'libraryToolbar' && document.querySelector('#btnImport').parentElement.id === 'libraryToolbar');
    check('顶栏不再显示库级批量导入', !document.querySelector('.top-actions').contains(document.querySelector('#btnBulkMode')) && !document.querySelector('.top-actions').contains(document.querySelector('#btnImport')));
    check('顶栏不显示插件按钮', !document.querySelector('#btnExt'));
    check('语言按钮保留文字且图谱入口使用 Remix Icon', document.querySelector('#btnLang').textContent.trim().length > 0 && !!document.querySelector('#btnGraphFromLib .remix-icon'));
    check('笔记库位于导入与关系图之间并带笔记图标', document.querySelector('#btnImport').nextElementSibling?.id === 'btnNotes' && document.querySelector('#btnNotes').nextElementSibling?.id === 'btnGraphFromLib' && !!document.querySelector('#btnNotes .ri-sticky-note-line') && !document.querySelector('.top-actions').contains(document.querySelector('#btnNotes')));
    check('关系图入口使用多节点关系图标', !!document.querySelector('#btnGraphFromLib .ri-mind-map') && !!document.querySelector('#btnGraphFromReader .ri-mind-map'));
    const brandLogo = document.querySelector('.brand-logo');
    check('窗口与品牌使用 PaperWeaveIcon.png', brandLogo.getAttribute('src').includes('PaperWeaveIcon.png') && brandLogo.complete && brandLogo.naturalWidth > 0);
    check('自定义窗口控制区包含最小化最大化与关闭', !!document.querySelector('#windowControls #btnWindowMinimize') && !!document.querySelector('#windowControls #btnWindowMaximize') && !!document.querySelector('#windowControls #btnWindowClose'));
    check('顶栏空白可拖动且控制区不触发拖动', getComputedStyle(document.querySelector('#topbar')).getPropertyValue('-webkit-app-region') === 'drag' && getComputedStyle(document.querySelector('#windowControls')).getPropertyValue('-webkit-app-region') === 'no-drag');
    if (typeof bridge.windowState === 'function') {
      const initialWindowState = await bridge.windowState();
      document.querySelector('#btnWindowMaximize').click();
      await sleep(250);
      const toggledWindowState = await bridge.windowState();
      check('自定义最大化按钮切换窗口状态', toggledWindowState.maximized !== initialWindowState.maximized);
      document.querySelector('#btnWindowMaximize').click();
      await sleep(250);
      check('再次点击还原窗口状态', (await bridge.windowState()).maximized === initialWindowState.maximized);
    }
    const previousTheme = document.documentElement.dataset.theme || 'dark';
    document.documentElement.dataset.theme = 'light';
    // 后台窗口可能暂停 CSS 过渡，先推进到终态再检查最终配色
    document.body.getAnimations().forEach(animation => animation.finish());
    await waitFor(() => getComputedStyle(document.body).backgroundColor === 'rgb(255, 255, 255)', 2000);
    check('亮色模式以纯白为主背景', ['body', '#topbar', '#libraryMain'].every(selector => getComputedStyle(document.querySelector(selector)).backgroundColor === 'rgb(255, 255, 255)'),
      ['body', '#topbar', '#libraryMain'].map(selector => getComputedStyle(document.querySelector(selector)).backgroundColor).join(' | ') + ' | theme=' + document.documentElement.dataset.theme + ' surface=' + getComputedStyle(document.body).getPropertyValue('--material-surface'));
    document.documentElement.dataset.theme = previousTheme;
    document.querySelector('#btnSettings').click();
    await sleep(100);
    const settingsInfo = await bridge.libInfo();
    check('存储设置显示当前 PDF 与数据目录', !document.querySelector('#settingsModal').classList.contains('hidden') && document.querySelector('#settingsLibraryDir').textContent === settingsInfo.libraryDir && document.querySelector('#settingsDataDir').textContent === settingsInfo.dataDir);
    document.querySelector('#settingsClose').click();
    check('存储设置弹窗关闭', document.querySelector('#settingsModal').classList.contains('hidden'));
    const materialSelects = [...document.querySelectorAll('select, #graphAuthorSummary')].filter(el => !el.closest('.graph-filter'));
    check('Material You 下拉菜单统一胶囊尺寸、焦点与自定义箭头', materialSelects.every(el => {
      const style = getComputedStyle(el);
      return parseFloat(style.borderTopLeftRadius) >= 20 && parseFloat(style.minHeight) >= 40 && parseFloat(style.paddingLeft) >= 16 && style.appearance === 'none' && style.backgroundImage.includes('data:image/svg+xml');
    }), `count=${materialSelects.length}`);
    check('所有原生下拉均接入统一选项弹出层', materialSelects.filter(el => el.tagName === 'SELECT').every(el => el.closest('.pw-select')?.querySelector('.pw-select-trigger')));
    const materialRootStyle = getComputedStyle(document.documentElement);
    check('Material You 设计令牌与组件表面统一应用',
      materialRootStyle.getPropertyValue('--material-primary').trim().toUpperCase() === '#D0BCFF' &&
      parseFloat(getComputedStyle(document.querySelector('.card')).borderTopLeftRadius) === 28 &&
      getComputedStyle(document.querySelector('#btnImport')).borderTopLeftRadius === '999px' &&
      ['#topbar', '#libSidebar', '.card'].every(selector => getComputedStyle(document.querySelector(selector)).backdropFilter === 'none'),
      ['#topbar', '#libSidebar', '.card'].map(selector => getComputedStyle(document.querySelector(selector)).backdropFilter).join(' | '));
    const libraryResizer = document.querySelector('#libSidebarResizer');
    const libraryListWidth = () => Math.round(parseFloat(getComputedStyle(document.querySelector('#libSidebar .libside-body')).width));
    const libraryWidthBefore = libraryListWidth();
    libraryResizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    const libraryWidthAfter = libraryListWidth();
    check('论文库列表边缘支持调整宽度并保存', libraryWidthAfter > libraryWidthBefore && Number(localStorage.getItem('pg-lib-sidebar-width')) === libraryWidthAfter,
      JSON.stringify({ before: libraryWidthBefore, after: libraryWidthAfter, saved: localStorage.getItem('pg-lib-sidebar-width') }));
    document.querySelector('#btnLibCollapse').click();
    document.querySelector('#btnLibToggle').click();
    check('论文库列表展开后保持调整宽度', libraryListWidth() === libraryWidthAfter && getComputedStyle(libraryResizer).display !== 'none');
    libraryResizer.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    await takeReadmeShot('01-library');

    // ---------- 2. 元数据提取 ----------
    const attention = state.papers.find(p => /Attention Is All You Need/i.test(p.title || ''));
    const bert = state.papers.find(p => /BERT/i.test(p.title || ''));
    const vit = state.papers.find(p => /Image is Worth/i.test(p.title || ''));
    check('标题自动提取 (Attention)', !!attention, attention ? attention.title : '');
    check('DOI 自动提取', attention && /10\.48550/.test(attention.doi || ''), attention && attention.doi);
    check('页数提取', attention && attention.pageCount === 3, attention && ('pages=' + attention.pageCount));
    check('手动导入默认 1 星', attention && attention.rating === 1, 'rating=' + (attention && attention.rating));

    // ---------- 2.5 未入库引用条目持久化 ----------
    await bridge.updatePaper(attention.id, { externalRefs: [
      { key: 'arxiv:1412.6980', dir: 'out', title: 'Adam: A Method for Stochastic Optimization', authors: ['D. P. Kingma', 'J. Ba'], year: '2015', venue: 'ICLR', doi: 'arXiv:1412.6980', arxivId: '1412.6980', citeCount: 100000, source: 'test', fetchedAt: Date.now(), downloadError: '未找到开放获取的 PDF（自测）', downloadTriedAt: Date.now() },
    ] });
    const wp = await bridge.getPaper(attention.id);
    check('未入库引用条目保存', Array.isArray(wp.externalRefs) && wp.externalRefs.length === 1 && wp.externalRefs[0].dir === 'out', 'ext=' + ((wp.externalRefs || []).length));

    // ---------- 3. 离线参考文献匹配（建立引用关系） ----------
    let totalAdded = 0;
    for (const p of state.papers) {
      const r = await bridge.autoMatchRefs(p.id);
      if (r.ok) totalAdded += r.added;
    }
    await refreshData();
    check('离线匹配建立引用关联', totalAdded >= 5, 'added=' + totalAdded);
    check('BERT→Attention 引用边存在', bert && attention && refsOf(bert.id).some(x => x.paper.id === attention.id));
    check('Attention 的被引列表包含 BERT 与 ViT',
      attention && bert && vit &&
      citesOf(attention.id).some(x => x.paper.id === bert.id) &&
      citesOf(attention.id).some(x => x.paper.id === vit.id),
      attention ? 'cites=' + citesOf(attention.id).length : '');

    // ---------- 4. 打开阅读器，渲染 PDF ----------
    const checkReaderChrome = (name) => {
      const appRect = document.querySelector('#app').getBoundingClientRect();
      const topbarRect = document.querySelector('#topbar').getBoundingClientRect();
      check(name, appRect.top === 0 && topbarRect.top === 0 && window.scrollY === 0,
        `app=${appRect.top} topbar=${topbarRect.top} window=${window.scrollY} html=${document.documentElement.scrollTop} body=${document.body.scrollTop} main=${document.querySelector('#main').scrollTop} reader=${document.querySelector('#readerView').scrollTop}`);
    };
    check('目标论文在库中', !!attention);
    await openReader(attention.id);
    await sleep(600);
    checkReaderChrome('打开论文后顶栏保持完整');
    const viewer = window.__pg.viewer;
    check('PDF 阅读器打开', viewer && viewer.pages.length === 3);
    check('阅读工具全部位于左侧栏', !!document.querySelector('#outlineRail .reader-controls') && !document.querySelector('#readerHeader .reader-controls'));
    check('阅读器目录下关系图按钮带文字标注', document.querySelector('#btnGraphFromReader .rail-label')?.textContent === '关系图' && document.querySelector('#btnOutline').nextElementSibling?.classList.contains('reader-controls'));
    const outlineButtonStyle = getComputedStyle(document.querySelector('#btnOutline'));
    const graphButtonStyle = getComputedStyle(document.querySelector('#btnGraphFromReader'));
    check('关系图按钮与目录按钮计算样式一致', ['width', 'minHeight', 'backgroundColor', 'borderTopLeftRadius', 'color'].every(key => graphButtonStyle[key] === outlineButtonStyle[key]),
      JSON.stringify({ outline: [outlineButtonStyle.width, outlineButtonStyle.minHeight, outlineButtonStyle.backgroundColor, outlineButtonStyle.borderTopLeftRadius], graph: [graphButtonStyle.width, graphButtonStyle.minHeight, graphButtonStyle.backgroundColor, graphButtonStyle.borderTopLeftRadius] }));
    check('左侧阅读工具按纵向排列', getComputedStyle(document.querySelector('#outlineRail .reader-controls')).flexDirection === 'column');
    check('打开论文时加载正文引用索引', viewer && viewer.citationEntries.length > 0, 'entries=' + (viewer ? viewer.citationEntries.length : 0));
    await sleep(1200);
    check('首屏页面即时渲染', viewer && viewer.pages[0].rendered && viewer.pages[0].viewport);
    // 滚动到底部触发懒渲染
    document.querySelector('#pdfScroll').scrollTop = 999999;
    const lazyRendered = await waitFor(() => viewer && viewer.pages.every(p => p.rendered && p.viewport), 20000);
    check('滚动后懒渲染完成', !!lazyRendered, viewer && `rendered=${viewer.pages.filter(p => p.rendered).length}/${viewer.pages.length}`);
    const textSpans = document.querySelectorAll('#pdfPages .pdf-page:nth-child(1) .textLayer span').length;
    check('文本层可用于选择', textSpans > 10, 'spans=' + textSpans);

    // ---------- 4.5 阅读辅助：搜索 / 目录 / 跳页 / 高亮防重叠 ----------
    const searchRes = await viewer.searchText('attention');
    check('全文搜索有结果', searchRes.length > 0, 'hits=' + searchRes.length);
    document.querySelector('#sideSearchInput').value = 'attention';
    document.querySelector('#sideSearchInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await sleep(500);
    const searchMark = document.querySelector('.search-hit-item mark');
    check('搜索命中保留原文字颜色', !!searchMark && getComputedStyle(searchMark).color === getComputedStyle(searchMark.closest('.search-hit-item')).color);
    await viewer.flashMatches(searchRes[0].page);
    await sleep(200);
    check('搜索命中临时高亮', document.querySelectorAll('.hl-box.search-hit').length > 0);
    viewer._boundPopup = { text: '  attention\n', pageNum: 1, quads: [] };
    document.querySelector('#selSearch').click();
    await sleep(400);
    check('选中文字可直接发起文内搜索', document.querySelector('#sideSearchInput').value === 'attention' && document.querySelector('#searchResults .search-hit-item') && document.querySelector('.tab[data-tab="search"]').classList.contains('active'));
    const outlineTxt = document.querySelector('#outlineList').textContent.trim();
    check('目录面板渲染（无大纲时给提示）', outlineTxt.length > 0);
    document.querySelector('#btnOutline').click();
    check('目录侧边栏展开', !document.querySelector('#outlinePanel').classList.contains('hidden'));
    document.querySelector('#btnOutlineClose').click();
    check('目录侧边栏收起', document.querySelector('#outlinePanel').classList.contains('hidden'));
    const fittingBeforeJump = viewer.fitWidth();
    const jumped = await viewer.jumpToPage(2);
    await fittingBeforeJump;
    const reachedPage = await waitFor(() => viewer.visiblePageNum() === 2, 15000);
    check('页码跳转', jumped && viewer.pages[1].rendered && !!reachedPage, 'cur=' + viewer.visiblePageNum());
    checkReaderChrome('页码跳转后顶栏保持完整');

    // ---------- 4.6 阅读器增强：适应宽度 / 侧栏收起 / 阅读位置记忆 ----------
    document.querySelector('#btnFitWidth').click();
    await sleep(600);
    check('适应宽度缩放', document.querySelector('#zoomLabel').textContent === '100%', document.querySelector('#zoomLabel').textContent);
    check('右侧面板收起按钮位于面板内部', document.querySelector('#btnTogglePanel').parentElement.parentElement.id === 'readerPanel');
    check('右侧分类竖向排列', getComputedStyle(document.querySelector('#readerPanel .tabs')).flexDirection === 'column'
      && getComputedStyle(document.querySelector('#readerPanel .tab')).writingMode === 'vertical-rl');
    document.querySelector('#btnTogglePanel').click();
    await sleep(800);
    check('右侧面板收起且分类仍可用', document.querySelector('#readerPanel').classList.contains('collapsed')
      && document.querySelector('#btnTogglePanel').getBoundingClientRect().width > 0);
    document.querySelector('#btnTogglePanel').click();
    await sleep(800);
    check('右侧面板展开', !document.querySelector('#readerPanel').classList.contains('collapsed'));
    document.querySelector('#readerPanel .tab.active').click();
    await sleep(200);
    check('点击当前分类收起对应面板', document.querySelector('#readerPanel').classList.contains('collapsed'));
    document.querySelector('.tab[data-tab="refs"]').click();
    await sleep(300);
    check('点击其他分类重新展开并切换', !document.querySelector('#readerPanel').classList.contains('collapsed')
      && document.querySelector('.tab[data-tab="refs"]').classList.contains('active')
      && !document.querySelector('#tab-refs').classList.contains('hidden'));
    // 阅读位置记忆：当前停留在第 2 页，等待滚动防抖保存
    let lpPaper;
    await waitFor(async () => {
      lpPaper = await bridge.getPaper(attention.id);
      return (lpPaper.lastPage || 0) >= 2;
    }, 15000);
    check('阅读位置已记忆', (lpPaper.lastPage || 0) >= 2, 'lastPage=' + lpPaper.lastPage);
    await openReader(attention.id);
    const restoredPage = await waitFor(() => viewer.visiblePageNum() === lpPaper.lastPage, 15000);
    check('重开后恢复阅读位置', !!restoredPage, `cur=${viewer.visiblePageNum()} expected=${lpPaper.lastPage}`);
    checkReaderChrome('恢复阅读位置后顶栏保持完整');

    // ---------- 4.7 引用面板：未入库条目与下载入口 ----------
    document.querySelector('.tab[data-tab="refs"]').click();
    await sleep(250);
    check('引用面板展示未入库条目', document.querySelectorAll('#refOutExt .ext-item').length === 1, 'items=' + document.querySelectorAll('#refOutExt .ext-item').length);
    check('未入库条目提供下载按钮', !!document.querySelector('#refOutExt .ext-dl'));
    check('全部下载按钮可见', !document.querySelector('#btnDlAllOut').classList.contains('hidden'));
    check('引用计数含未入库数', document.querySelector('#refOutCount').textContent.includes('+1'), document.querySelector('#refOutCount').textContent);
    const refInSearch = document.querySelector('#refInSearch');
    refInSearch.value = 'BERT';
    refInSearch.dispatchEvent(new Event('input'));
    check('被引面板搜索过滤', document.querySelectorAll('#refInList .ref-item').length === 1 && document.querySelector('#refInList').textContent.includes('BERT'));
    refInSearch.value = '';
    refInSearch.dispatchEvent(new Event('input'));
    const refInSort = document.querySelector('#refInSort');
    refInSort.value = 'title';
    refInSort.dispatchEvent(new Event('change'));
    const refTitles = [...document.querySelectorAll('#refInList .r-title')].map(el => el.textContent);
    check('引用按标题首字母排序', state.refSort === 'title' && refTitles.every((title, i) => i === 0 || refTitles[i - 1].localeCompare(title, 'zh', { sensitivity: 'base' }) <= 0), refTitles.join(' | '));
    refInSort.value = 'author';
    refInSort.dispatchEvent(new Event('change'));
    const refAuthors = [...document.querySelectorAll('#refInList .r-sub')].map(el => el.textContent.split(' · ')[0]);
    check('引用按作者首字母排序', state.refSort === 'author' && refAuthors.every((author, i) => i === 0 || refAuthors[i - 1].localeCompare(author, 'zh', { sensitivity: 'base' }) <= 0), refAuthors.join(' | '));
    refInSort.value = 'year';
    refInSort.dispatchEvent(new Event('change'));
    const refYears = [...document.querySelectorAll('#refInList .r-sub')].map(el => Number(el.textContent.match(/\b(?:19|20)\d{2}\b/)?.[0] || -1));
    check('引用按时间排序', state.refSort === 'year' && refYears.every((year, i) => i === 0 || refYears[i - 1] >= year), refYears.join(','));
    const failurePanel = document.querySelector('#refsDownloadFailures');
    check('无开放获取 PDF 的失败列表置顶并默认展开', !failurePanel.classList.contains('hidden') && failurePanel.open && failurePanel.textContent.includes('未找到开放获取的 PDF'));
    const originalRetryDownload = bridge.downloadRef;
    let retryCalls = 0;
    bridge.downloadRef = async () => { retryCalls++; return { ok: false, error: '未找到开放获取的 PDF（自测重试）' }; };
    failurePanel.querySelector('.df-retry').click();
    await sleep(700);
    bridge.downloadRef = originalRetryDownload;
    check('失败原因列表允许逐条重试', retryCalls === 1 && document.querySelectorAll('#refsDownloadFailures .df-retry').length === 1, 'calls=' + retryCalls);
    // 防重叠：故意构造两行重叠的 quad，渲染后不得出现垂直重叠的色块
    viewer.annotations.push({
      id: 'a_test_overlap', type: 'highlight', page: 1,
      quads: [
        { x: 0.05, y: 0.20, w: 0.6, h: 0.03 },
        { x: 0.05, y: 0.225, w: 0.6, h: 0.03 }, // 与上一行重叠 0.005
        { x: 0.05, y: 0.25, w: 0.6, h: 0.03 },
      ],
      color: '#ffe74a', text: 'overlap-test', createdAt: Date.now(),
    });
    viewer._renderAnnotationsFor(viewer.pages[0]);
    const boxes = [...viewer.pages[0].hlLayer.querySelectorAll('.hl-box')].map(b => b.getBoundingClientRect());
    let overlapErr = 0;
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i], b = boxes[j];
      const vOverlap = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      const hOverlap = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      if (vOverlap > 0.5 && hOverlap > 0.5) overlapErr++;
    }
    check('多行高亮无重叠（颜色均匀）', overlapErr === 0, 'overlaps=' + overlapErr);
    const oi = viewer.annotations.findIndex(a => a.id === 'a_test_overlap');
    if (oi >= 0) viewer.annotations.splice(oi, 1);
    viewer._renderAnnotationsFor(viewer.pages[0]);

    await sleep(400);
    await takeReadmeShot('02-reader');

    // ---------- 5. 高亮批注 ----------
    viewer.annotations.push({
      id: 'a_test_hl', type: 'highlight', page: 1,
      quads: [{ x: 0.1, y: 0.1, w: 0.5, h: 0.03 }],
      color: '#ffe74a', text: 'The dominant sequence transduction models', comment: '核心句', createdAt: Date.now(),
    });
    viewer._save();
    viewer._renderAnnotations();
    const savedAnns = await bridge.listAnnotations(attention.id);
    check('高亮保存成功', savedAnns.some(a => a.id === 'a_test_hl' && a.type === 'highlight'), 'count=' + savedAnns.length);
    const hlBoxes = document.querySelectorAll('.hl-box').length;
    check('高亮渲染到页面', hlBoxes >= 1, 'boxes=' + hlBoxes);
    check('高亮图层作为文字背景混合而非覆盖文字', getComputedStyle(viewer.pages[0].hlLayer).mixBlendMode === 'multiply' && getComputedStyle(viewer.pages[0].textLayerEl).mixBlendMode === 'multiply');
    check('有批注的高亮在页边显示卡片与引线', !!viewer.pages[0].noteRail.querySelector('.pdf-margin-note') && !!viewer.pages[0].noteLines.querySelector('path'));
    const noteUnderline = viewer.pages[0].hlLayer.querySelector('.annotation-underline');
    check('文字批注保留下划线标记', !!noteUnderline && noteUnderline.getBoundingClientRect().height <= 3);
    const noteBackground = viewer.pages[0].hlLayer.querySelector('.hl-box[data-annotation-id="a_test_hl"]:not(.annotation-underline)');
    check('文字批注同时保留原高亮底色', !!noteBackground && noteBackground.getBoundingClientRect().height > noteUnderline.getBoundingClientRect().height + 4);
    check('分享图标与两种导出选项存在', !!document.querySelector('#btnExportShare .ri-share-forward-line') && !!document.querySelector('#btnExportRenderedPdf') && !!document.querySelector('#btnExportPackage') && !!document.querySelector('#btnImportPackage'));
    document.querySelector('#exportShare').dispatchEvent(new PointerEvent('pointerenter', { bubbles: true }));
    check('悬浮分享图标展开导出菜单', !document.querySelector('#exportMenu').classList.contains('hidden') && document.querySelector('#btnExportShare').getAttribute('aria-expanded') === 'true');
    window.getSelection().removeAllRanges();
    const highlightRect = viewer.pages[0].wrap.getBoundingClientRect();
    const highlightClick = () => viewer.pages[0].wrap.dispatchEvent(new MouseEvent('click', {
      bubbles: true, clientX: highlightRect.left + highlightRect.width * 0.3,
      clientY: highlightRect.top + highlightRect.height * 0.115,
    }));
    highlightClick();
    check('点击已有高亮打开操作菜单', !document.querySelector('#highlightMenu').classList.contains('hidden'));
    document.querySelector('#highlightMenu .hl-dot[data-color="#7bf1a8"]').click();
    check('菜单更改高亮颜色', viewer.annotations.find(a => a.id === 'a_test_hl').color === '#7bf1a8');
    highlightClick();
    document.querySelector('#highlightMenuComment').click();
    check('菜单打开批注编辑框', !document.querySelector('#notePopup').classList.contains('hidden'));
    document.querySelector('#notePopupText').value = '**更新批注**\n\n- Markdown 要点';
    document.querySelector('#notePopupPreview').click();
    check('批注编辑器支持 Markdown 预览', !!document.querySelector('#notePopupMarkdown strong') && !!document.querySelector('#notePopupMarkdown li'));
    document.querySelector('#notePopupSave').click();
    const updatedMarginNote = viewer.pages[0].noteRail.querySelector('.pdf-margin-note');
    check('编辑批注同步页边卡片并渲染 Markdown', updatedMarginNote?.textContent.includes('更新批注') && !!updatedMarginNote?.querySelector('strong') && !!updatedMarginNote?.querySelector('li'));
    check('批注引线从下划线指向页边卡片', !!viewer.pages[0].noteLines.querySelector('path[d]'));
    document.querySelector('.tab[data-tab="annots"]').click();
    check('批注列表渲染 Markdown', !!document.querySelector('#annotList .a-comment strong'));
    const laneAnnotations = [
      { id: 'a_test_lane_1', type: 'highlight', page: 1, quads: [{ x: 0.1, y: 0.1, w: 0.5, h: 0.03 }], color: '#7ac7ff', text: '重叠批注一', comment: '重叠批注一', createdAt: Date.now() },
      { id: 'a_test_lane_2', type: 'highlight', page: 1, quads: [{ x: 0.1, y: 0.1, w: 0.5, h: 0.03 }], color: '#ff9ad5', text: '重叠批注二', comment: '重叠批注二', createdAt: Date.now() },
    ];
    viewer.annotations.push(...laneAnnotations);
    viewer._renderAnnotations();
    const laneBoxes = [...viewer.pages[0].hlLayer.querySelectorAll('.annotation-underline')].map(b => b.getBoundingClientRect());
    let laneOverlap = 0;
    for (let i = 0; i < laneBoxes.length; i++) for (let j = i + 1; j < laneBoxes.length; j++) {
      const a = laneBoxes[i], b = laneBoxes[j];
      if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.2 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.2) laneOverlap++;
    }
    check('重合批注下划线自动分配独立轨道', laneBoxes.length >= 3 && laneOverlap === 0, 'overlaps=' + laneOverlap);
    const laneTops = laneBoxes.map(box => box.top).sort((a, b) => a - b);
    const minLaneGap = Math.min(...laneTops.slice(1).map((top, i) => top - laneTops[i]));
    check('同色下划线具有清晰垂直间距', minLaneGap >= 6, 'gap=' + minLaneGap.toFixed(2));
    const leaderSegments = [...viewer.pages[0].noteLines.querySelectorAll('path')].map(path => {
      const n = path.getAttribute('d').match(/M\s+([\d.-]+)\s+([\d.-]+)\s+H\s+([\d.-]+)\s+V\s+([\d.-]+)\s+H\s+([\d.-]+)/).slice(1).map(Number);
      return [
        { x1: n[0], y1: n[1], x2: n[2], y2: n[1] },
        { x1: n[2], y1: n[1], x2: n[2], y2: n[3] },
        { x1: n[2], y1: n[3], x2: n[4], y2: n[3] },
      ];
    });
    const leadersCross = (a, b) => {
      const av = a.x1 === a.x2, bv = b.x1 === b.x2;
      if (av && bv) return Math.abs(a.x1 - b.x1) < 0.1 && Math.min(Math.max(a.y1, a.y2), Math.max(b.y1, b.y2)) - Math.max(Math.min(a.y1, a.y2), Math.min(b.y1, b.y2)) > 0.1;
      if (!av && !bv) return Math.abs(a.y1 - b.y1) < 0.1 && Math.min(Math.max(a.x1, a.x2), Math.max(b.x1, b.x2)) - Math.max(Math.min(a.x1, a.x2), Math.min(b.x1, b.x2)) > 0.1;
      const v = av ? a : b, h = av ? b : a;
      return v.x1 > Math.min(h.x1, h.x2) + 0.1 && v.x1 < Math.max(h.x1, h.x2) - 0.1 && h.y1 > Math.min(v.y1, v.y2) + 0.1 && h.y1 < Math.max(v.y1, v.y2) - 0.1;
    };
    let leaderCrossings = 0;
    for (let i = 0; i < leaderSegments.length; i++) for (let j = i + 1; j < leaderSegments.length; j++) {
      for (const a of leaderSegments[i]) for (const b of leaderSegments[j]) if (leadersCross(a, b)) leaderCrossings++;
    }
    check('页边引线无交叉或共用线段', leaderSegments.length >= 3 && leaderCrossings === 0, 'crossings=' + leaderCrossings);
    const leaderChannels = leaderSegments.map(segments => segments[1].x1).sort((a, b) => a - b);
    const minLeaderGap = Math.min(...leaderChannels.slice(1).map((x, i) => x - leaderChannels[i]));
    check('同色页边引线具有清晰水平间距', minLeaderGap >= 6, 'gap=' + minLeaderGap.toFixed(2));
    for (const ann of laneAnnotations) {
      const index = viewer.annotations.findIndex(a => a.id === ann.id);
      if (index >= 0) viewer.annotations.splice(index, 1);
    }
    viewer._renderAnnotations();
    viewer.annotations.push({ id: 'a_test_delete', type: 'highlight', page: 1,
      quads: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }], color: '#ffe74a', text: '待删除', comment: '', createdAt: Date.now() });
    viewer._renderAnnotations();
    viewer.pages[0].wrap.dispatchEvent(new MouseEvent('click', { bubbles: true,
      clientX: highlightRect.left + highlightRect.width * 0.2,
      clientY: highlightRect.top + highlightRect.height * 0.21 }));
    document.querySelector('#highlightMenuDelete').click();
    check('菜单删除高亮', !viewer.annotations.some(a => a.id === 'a_test_delete'));

    // ---------- 5.5 鼠标中心平滑缩放：页面、文字与高亮必须共享同一坐标系 ----------
    await viewer.jumpToPage(1, 'auto');
    await sleep(250);
    const zoomPage = viewer.pages[0];
    const zoomSpans = [...zoomPage.textLayerEl.querySelectorAll('span')];
    const scrollRect = document.querySelector('#pdfScroll').getBoundingClientRect();
    const zoomSpanIndex = zoomSpans.findIndex(s => {
      const r = s.getBoundingClientRect();
      return r.width > 30 && r.height > 5 && r.top >= scrollRect.top && r.bottom <= scrollRect.bottom;
    });
    const zoomSpan = zoomSpans[zoomSpanIndex];
    check('缩放测试找到可见文字', !!zoomSpan, 'index=' + zoomSpanIndex);
    if (zoomSpan) {
      const textRect = zoomPage.textLayerEl.getBoundingClientRect();
      const spanRect = zoomSpan.getBoundingClientRect();
      const zoomAnn = {
        id: 'a_test_zoom', type: 'highlight', page: 1,
        quads: [{
          x: (spanRect.left - textRect.left) / textRect.width,
          y: (spanRect.top - textRect.top) / textRect.height,
          w: spanRect.width / textRect.width,
          h: spanRect.height / textRect.height,
        }],
        color: '#7ac7ff', text: 'zoom-alignment-test', createdAt: Date.now(),
      };
      viewer.annotations.push(zoomAnn);
      viewer._renderAnnotationsFor(zoomPage);
      const zoomBox = [...zoomPage.hlLayer.querySelectorAll('.hl-box')].find(b => b.title === zoomAnn.text);
      const beforePageRect = zoomPage.wrap.getBoundingClientRect();
      const beforeBoxRect = zoomBox.getBoundingClientRect();
      const anchor = {
        clientX: beforePageRect.left + beforePageRect.width * 0.55,
        clientY: beforePageRect.top + Math.min(beforePageRect.height * 0.3, 180),
      };
      const anchorRatio = {
        x: (anchor.clientX - beforePageRect.left) / beforePageRect.width,
        y: (anchor.clientY - beforePageRect.top) / beforePageRect.height,
      };
      const zoomResult = viewer.zoom(1.2, anchor);
      // 故意不等待重绘：交互帧必须立即缩放，不能在后台 PDF 重绘完成后才更新。
      const immediatePageRect = zoomPage.wrap.getBoundingClientRect();
      const immediateBoxRect = zoomBox.getBoundingClientRect();
      const anchorErr = Math.hypot(
        immediatePageRect.left + immediatePageRect.width * anchorRatio.x - anchor.clientX,
        immediatePageRect.top + immediatePageRect.height * anchorRatio.y - anchor.clientY,
      );
      check('鼠标中心缩放即时生效且锚点不动',
        immediatePageRect.width > beforePageRect.width * 1.1 && anchorErr < 1.5,
        'width=' + beforePageRect.width.toFixed(1) + '→' + immediatePageRect.width.toFixed(1) + ', anchorErr=' + anchorErr.toFixed(2));
      check('高亮随文字即时同步缩放',
        immediateBoxRect.width > beforeBoxRect.width * 1.1,
        'width=' + beforeBoxRect.width.toFixed(1) + '→' + immediateBoxRect.width.toFixed(1));
      await zoomResult;
      await sleep(900);
      const settledSpan = zoomPage.textLayerEl.querySelectorAll('span')[zoomSpanIndex];
      const settledBox = [...zoomPage.hlLayer.querySelectorAll('.hl-box')].find(b => b.title === zoomAnn.text);
      const settledSpanRect = settledSpan.getBoundingClientRect();
      const settledBoxRect = settledBox.getBoundingClientRect();
      const alignErr = Math.max(
        Math.abs(settledSpanRect.left - settledBoxRect.left),
        Math.abs(settledSpanRect.top - settledBoxRect.top),
        Math.abs(settledSpanRect.width - settledBoxRect.width),
        Math.abs(settledSpanRect.height - settledBoxRect.height),
      );
      check('高清重绘后高亮仍与文字对齐', alignErr < 1.5, 'alignErr=' + alignErr.toFixed(2));
      let continuousAnchorErr = 0;
      for (let i = 0; i < 12; i++) {
        const r0 = zoomPage.wrap.getBoundingClientRect();
        const ratio = {
          x: (anchor.clientX - r0.left) / r0.width,
          y: (anchor.clientY - r0.top) / r0.height,
        };
        viewer.zoom(i % 2 === 0 ? 1.04 : 1 / 1.04, anchor);
        const r1 = zoomPage.wrap.getBoundingClientRect();
        continuousAnchorErr = Math.max(continuousAnchorErr, Math.hypot(
          r1.left + r1.width * ratio.x - anchor.clientX,
          r1.top + r1.height * ratio.y - anchor.clientY,
        ));
      }
      check('连续放大缩小不累积鼠标锚点漂移', continuousAnchorErr < 1.5, 'maxErr=' + continuousAnchorErr.toFixed(2));
      await sleep(900);
      const continuousSpan = zoomPage.textLayerEl.querySelectorAll('span')[zoomSpanIndex].getBoundingClientRect();
      const continuousBox = [...zoomPage.hlLayer.querySelectorAll('.hl-box')].find(b => b.title === zoomAnn.text).getBoundingClientRect();
      const continuousAlignErr = Math.max(
        Math.abs(continuousSpan.left - continuousBox.left),
        Math.abs(continuousSpan.top - continuousBox.top),
        Math.abs(continuousSpan.width - continuousBox.width),
        Math.abs(continuousSpan.height - continuousBox.height),
      );
      check('连续缩放重绘后高亮位置保持稳定', continuousAlignErr < 1.5, 'alignErr=' + continuousAlignErr.toFixed(2));
      viewer.annotations.splice(viewer.annotations.indexOf(zoomAnn), 1);
      viewer._renderAnnotationsFor(zoomPage);
      document.querySelector('#btnFitWidth').click();
      await sleep(800);
      const fittedPage = zoomPage.wrap.getBoundingClientRect();
      const fittedViewport = document.querySelector('#pdfScroll').getBoundingClientRect();
      const centerError = (fittedPage.left + fittedPage.right) / 2 - (fittedViewport.left + document.querySelector('#pdfScroll').clientWidth / 2);
      check('有页边批注时论文正文仍居中', Math.abs(centerError) < 2,
        'centerErr=' + centerError.toFixed(1) + ' scrollLeft=' + document.querySelector('#pdfScroll').scrollLeft + ' pagesWidth=' + document.querySelector('#pdfPages').getBoundingClientRect().width);
      viewer.zoom(2.5, { clientX: fittedViewport.left + fittedViewport.width / 2, clientY: fittedViewport.top + fittedViewport.height / 2 });
      const pdfScroll = document.querySelector('#pdfScroll');
      pdfScroll.scrollLeft = 0;
      const leftEdge = zoomPage.wrap.getBoundingClientRect().left - pdfScroll.getBoundingClientRect().left;
      check('放大后可平移到论文左边缘', leftEdge >= -2, 'left=' + leftEdge.toFixed(1));
      pdfScroll.scrollLeft = pdfScroll.scrollWidth;
      const rightEdge = zoomPage.wrap.getBoundingClientRect().right - pdfScroll.getBoundingClientRect().right;
      check('放大后可平移到论文右边缘', rightEdge <= 2, 'right=' + rightEdge.toFixed(1));
      await waitFor(() => zoomPage.noteRail && zoomPage.noteRail.querySelector('.pdf-margin-note'), 5000);
      const noteRight = zoomPage.noteRail.querySelector('.pdf-margin-note').getBoundingClientRect().right - pdfScroll.getBoundingClientRect().right;
      check('放大后仍可滚动查看页边批注', noteRight <= 2, 'noteRight=' + noteRight.toFixed(1));
      document.querySelector('#btnFitWidth').click();
      await sleep(800);
    }

    // ---------- 5.6 双栏选区：同线不同栏分开，同栏碎片仍合并 ----------
    const columnPage = viewer.pages[0];
    const columnTextLayer = columnPage.textLayerEl;
    const leftColumnSpan = document.createElement('span');
    const rightColumnSpan = document.createElement('span');
    leftColumnSpan.textContent = 'Left column selected text';
    rightColumnSpan.textContent = 'Right column selected text';
    leftColumnSpan.style.cssText = 'left:60px;top:500px;font:12px Arial;transform:none;';
    rightColumnSpan.style.cssText = 'left:600px;top:500px;font:12px Arial;transform:none;';
    columnTextLayer.append(leftColumnSpan, rightColumnSpan);
    const columnSelection = window.getSelection();
    let columnRawRects = [];
    const selectColumnSpans = () => {
      const range = document.createRange();
      range.setStart(leftColumnSpan.firstChild, 0);
      range.setEnd(rightColumnSpan.firstChild, rightColumnSpan.firstChild.length);
      columnSelection.removeAllRanges();
      columnSelection.addRange(range);
      columnRawRects = [...range.getClientRects()].map(r => ({
        left: +r.left.toFixed(1), right: +r.right.toFixed(1), top: +r.top.toFixed(1), height: +r.height.toFixed(1),
      }));
      viewer._onMouseUp();
      return viewer._boundPopup ? viewer._boundPopup.quads : [];
    };
    const columnQuads = selectColumnSpans();
    const columnLayerRect = columnTextLayer.getBoundingClientRect();
    const columnPixels = columnQuads.map(q => ({
      left: columnLayerRect.left + q.x * columnLayerRect.width,
      right: columnLayerRect.left + (q.x + q.w) * columnLayerRect.width,
    })).sort((a, b) => a.left - b.left);
    const columnGap = columnPixels.length === 2 ? columnPixels[1].left - columnPixels[0].right : 0;
    check('双栏同线选区保留栏间空白', columnPixels.length === 2 && columnGap > 100,
      'quads=' + columnPixels.length + ', gap=' + columnGap.toFixed(1));

    // 两个文本片段仍在同一栏、只有 4px 间隙时，应保持为一条连续高亮。
    const leftSpanRect = leftColumnSpan.getBoundingClientRect();
    const layoutScale = columnLayerRect.width / columnPage.viewport.width;
    rightColumnSpan.style.left = ((leftSpanRect.right - columnLayerRect.left + 4) / layoutScale) + 'px';
    const actualSmallGap = rightColumnSpan.getBoundingClientRect().left - leftColumnSpan.getBoundingClientRect().right;
    const singleColumnQuads = selectColumnSpans();
    check('同栏小间隙文本碎片连续合并', singleColumnQuads.length === 1,
      'quads=' + singleColumnQuads.length + ', gap=' + actualSmallGap.toFixed(1) + ', raw=' + JSON.stringify(columnRawRects));
    columnSelection.removeAllRanges();
    viewer.opts.selPopup.classList.add('hidden');
    viewer._boundPopup = null;
    leftColumnSpan.remove();
    rightColumnSpan.remove();

    const columnOverlapAnn = {
      id: 'a_test_column_overlap', type: 'highlight', page: 1,
      quads: [
        { x: 0.06, y: 0.20, w: 0.38, h: 0.03 },
        { x: 0.56, y: 0.20, w: 0.38, h: 0.03 },
        { x: 0.06, y: 0.225, w: 0.38, h: 0.03 },
        { x: 0.56, y: 0.225, w: 0.38, h: 0.03 },
      ],
      color: '#ffe74a', text: 'column-overlap-test', createdAt: Date.now(),
    };
    viewer.annotations.push(columnOverlapAnn);
    viewer._renderAnnotationsFor(columnPage);
    const columnOverlapBoxes = [...columnPage.hlLayer.querySelectorAll('.hl-box')]
      .filter(b => b.title === columnOverlapAnn.text).map(b => b.getBoundingClientRect());
    let columnOverlapErr = 0;
    for (let i = 0; i < columnOverlapBoxes.length; i++) for (let j = i + 1; j < columnOverlapBoxes.length; j++) {
      const a = columnOverlapBoxes[i], b = columnOverlapBoxes[j];
      if (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.5 &&
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 0.5) columnOverlapErr++;
    }
    check('双栏相邻行高亮无重叠', columnOverlapErr === 0, 'overlaps=' + columnOverlapErr);
    viewer.annotations.splice(viewer.annotations.indexOf(columnOverlapAnn), 1);
    viewer._renderAnnotationsFor(columnPage);

    // ---------- 5.7 正文引用标记：跨文本片段、范围展开、作者年份与无效编号 ----------
    const hoverFixtures = [
      { id: 'ref_1', order: 1, number: 1, surname: 'vaswani', year: '2017', title: attention.title, kind: 'library', paper: attention, external: null, raw: 'Attention reference' },
      { id: 'ref_2', order: 2, number: 2, surname: 'kingma', year: '2015', title: 'Adam: A Method for Stochastic Optimization', kind: 'external', paper: null, external: (await bridge.getPaper(attention.id)).externalRefs[0], raw: 'Adam reference' },
      { id: 'ref_3', order: 3, number: 3, surname: 'unknown', year: '2020', title: 'Unresolved reference', kind: 'raw', paper: null, external: null, raw: 'Unresolved reference raw text' },
    ];
    check('引用标记定位接口已注册', typeof viewer.setCitationIndex === 'function');
    if (typeof viewer.setCitationIndex === 'function') {
      const markerSpans = [];
      const makeMarkerSpan = (text, left, top) => {
        const s = document.createElement('span');
        s.textContent = text;
        s.style.cssText = `left:${left}px;top:${top}px;font:12px Arial;transform:none;`;
        columnTextLayer.appendChild(s);
        markerSpans.push(s);
        return s;
      };
      makeMarkerSpan('See [', 60, 550);
      const numericSpan = makeMarkerSpan('1–2]', 92, 550);
      const authorSpan = makeMarkerSpan('Vaswani et al. (2017)', 60, 575);
      const invalidSpan = makeMarkerSpan('[99]', 60, 600);
      viewer.setCitationIndex(hoverFixtures);
      viewer._buildCitationMarkers(columnPage);
      const numericMarker = columnPage.citationMarkers.find(m => m.entryIds.includes('ref_1') && m.entryIds.includes('ref_2'));
      check('跨片段数字范围引用展开', !!numericMarker, columnPage.citationMarkers.map(m => m.entryIds.join(',')).join('|'));
      check('作者年份引用匹配', columnPage.citationMarkers.some(m => m.entryIds.includes('ref_1') && m !== numericMarker));
      check('无效编号不生成引用标记', !columnPage.citationMarkers.some(m => m.entryIds.includes('ref_99')));
      const nr = numericSpan.getBoundingClientRect();
      const hit = viewer._citationAtPoint(nr.left + 2, nr.top + nr.height / 2);
      check('鼠标位置返回对应引用条目', hit && hit.entries.length === 2, hit ? hit.entries.map(e => e.id).join(',') : 'null');
      const ar = authorSpan.getBoundingClientRect();
      const authorHit = viewer._citationAtPoint(ar.left + ar.width / 2, ar.top + ar.height / 2);
      check('作者年份悬浮精确返回库内论文', authorHit && authorHit.entries.length === 1 && authorHit.entries[0].id === 'ref_1', authorHit ? authorHit.entries.map(e => e.id).join(',') : 'null');
      markerSpans.forEach(s => s.remove());
      viewer.setCitationIndex([]);
    }

    // ---------- 5.8 引用浮窗：三类卡片、摘要展开、移入保持与 Esc ----------
    let CitationPopupClass = null;
    try { ({ CitationPopup: CitationPopupClass } = await import('./citation-popup.js')); } catch (_) {}
    check('引用浮窗组件可加载', !!CitationPopupClass);
    if (CitationPopupClass) {
      const popupRoot = document.createElement('div');
      document.body.appendChild(popupRoot);
      const popup = new CitationPopupClass({
        root: popupRoot,
        onOpenPaper: () => {},
        onDownload: async () => null,
      });
      popup.show(hoverFixtures, { clientX: 500, clientY: 300 });
      check('浮窗显示库内未入库和原始条目卡片',
        popupRoot.querySelectorAll('.citation-card.library').length === 1 &&
        popupRoot.querySelectorAll('.citation-card.external').length === 1 &&
        popupRoot.querySelectorAll('.citation-card.raw').length === 1);
      const abstractDetails = popupRoot.querySelector('details.citation-abstract');
      abstractDetails.querySelector('summary').click();
      check('库内论文摘要可展开', abstractDetails.open === true);
      const mdTitleEntry = { id: 'ref_md', order: 4, number: 4, title: '**Bold** Title', kind: 'library', paper: { ...attention, title: '**Bold** Title' }, external: null, raw: '' };
      popup.show([mdTitleEntry], { clientX: 500, clientY: 300 });
      check('引用浮窗标题渲染 Markdown', popupRoot.querySelector('.citation-title strong')?.textContent === 'Bold', popupRoot.querySelector('.citation-title')?.innerHTML.slice(0, 60));
      popup.show(hoverFixtures, { clientX: 500, clientY: 300 });
      popupRoot.dispatchEvent(new PointerEvent('pointerenter', { bubbles: false }));
      popup.scheduleHide();
      await sleep(220);
      check('鼠标移入浮窗后保持显示', !popupRoot.classList.contains('hidden'));
      await takeReadmeShot('03-citation-popup');
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      check('Esc 关闭引用浮窗', popupRoot.classList.contains('hidden'));
      popup.destroy();
      popupRoot.remove();

      // 下载失败允许重试，第二次成功后同一卡片升级为库内状态。
      const statefulRoot = document.createElement('div');
      document.body.appendChild(statefulRoot);
      let attempts = 0;
      const statefulPopup = new CitationPopupClass({
        root: statefulRoot,
        onOpenPaper: () => {},
        onDownload: async () => (++attempts === 1 ? null : attention),
      });
      statefulPopup.show([hoverFixtures[1]], { clientX: 500, clientY: 300 });
      statefulRoot.querySelector('.citation-download').click();
      await sleep(20);
      check('浮窗下载失败显示错误并允许重试',
        !!statefulRoot.querySelector('.citation-error') && !statefulRoot.querySelector('.citation-download').disabled);
      statefulRoot.querySelector('.citation-download').click();
      await sleep(20);
      check('浮窗下载成功原地升级为库内卡片', !!statefulRoot.querySelector('.citation-card.library'));
      statefulPopup.destroy();
      statefulRoot.remove();
    }

    // 真实 app 下载链路使用 mock 网络结果，验证 downloadOneRef 返回值与索引刷新。
    const appPopup = window.__pg.citationPopup;
    if (appPopup) {
      const originalDownload = bridge.downloadRef;
      const originalSetIndex = viewer.setCitationIndex.bind(viewer);
      const originalExternals = (await bridge.getPaper(attention.id)).externalRefs;
      let indexRefreshes = 0;
      viewer.setCitationIndex = (entries) => { indexRefreshes++; return originalSetIndex(entries); };
      bridge.downloadRef = async (paperId, key) => {
        const current = await bridge.getPaper(paperId);
        await bridge.updatePaper(paperId, { externalRefs: current.externalRefs.filter(e => e.key !== key) });
        return { ok: true, paper: attention, duplicate: true };
      };
      appPopup.show([hoverFixtures[1]], { clientX: 500, clientY: 300 });
      appPopup.root.querySelector('.citation-download').click();
      await sleep(700);
      check('真实下载链路返回论文并更新浮窗', !!appPopup.root.querySelector('.citation-card.library'));
      check('下载完成后正文引用索引已刷新', indexRefreshes >= 1, 'refreshes=' + indexRefreshes);
      bridge.downloadRef = originalDownload;
      viewer.setCitationIndex = originalSetIndex;
      await bridge.updatePaper(attention.id, { externalRefs: originalExternals });
      await refreshData();
      appPopup.hide();
    }

    // ---------- 6. 便利贴 ----------
    viewer.annotations.push({
      id: 'a_test_sticky', type: 'sticky', page: 2, x: 0.3, y: 0.4,
      color: '#ff7a4a', comment: '这里的方法值得借鉴', createdAt: Date.now(),
    });
    viewer._save();
    viewer._renderAnnotations();
    const saved2 = await bridge.listAnnotations(attention.id);
    check('便利贴保存成功', saved2.some(a => a.id === 'a_test_sticky' && a.comment.includes('借鉴')));
    const stickyPdfPage = viewer.pages[1];
    if (stickyPdfPage.renderTask) await stickyPdfPage.renderTask.promise.catch(() => {});
    if (!stickyPdfPage.rendered) await viewer._renderPage(stickyPdfPage, viewer._renderToken, viewer.scale);
    viewer._renderAnnotations();
    check('便利贴图标渲染', document.querySelectorAll('.sticky-icon').length >= 1);
    await sleep(300);
    await takeReadmeShot('03-reader-annot');

    // ---------- 6.5 渲染 PDF：真实生成并重新打开，检查页面与批注像素 ----------
    let renderedBytes = null;
    let renderedSaveResult = null;
    const originalRenderedExport = bridge.exportRenderedPdf;
    const invalidRenderedResult = await originalRenderedExport(attention.id, new Uint8Array([1, 2, 3, 4]));
    check('渲染 PDF 保存接口拒绝无效字节', invalidRenderedResult && !invalidRenderedResult.ok && invalidRenderedResult.error.includes('有效的 PDF'), JSON.stringify(invalidRenderedResult));
    bridge.exportRenderedPdf = async (paperId, bytes) => {
      renderedBytes = bytes.slice();
      renderedSaveResult = await originalRenderedExport(paperId, bytes);
      return renderedSaveResult;
    };
    document.querySelector('#btnExportRenderedPdf').click();
    for (let i = 0; i < 150 && !renderedSaveResult; i++) await sleep(200);
    bridge.exportRenderedPdf = originalRenderedExport;
    check('渲染 PDF 经分享菜单导出并通过 IPC 保存', renderedSaveResult && renderedSaveResult.ok && /rendered-selftest\.pdf$/.test(renderedSaveResult.path || ''), JSON.stringify(renderedSaveResult));
    check('渲染 PDF 字节格式正确', renderedBytes && new TextDecoder('latin1').decode(renderedBytes.subarray(0, 5)) === '%PDF-', renderedBytes ? 'bytes=' + renderedBytes.length : '未生成文件');
    if (renderedBytes) {
      const pdfjs = await import('pdfjs');
      const renderedDoc = await pdfjs.getDocument({ data: renderedBytes.slice() }).promise;
      check('渲染 PDF 可由阅读器重新打开且页数完整', renderedDoc.numPages === 3, 'pages=' + renderedDoc.numPages);
      const exportPixels = async pageNumber => {
        const page = await renderedDoc.getPage(pageNumber);
        const viewport = page.getViewport({ scale: 1 });
        const canvas = document.createElement('canvas');
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const context = canvas.getContext('2d');
        await page.render({ canvasContext: context, viewport }).promise;
        return { page, viewport, data: context.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height };
      };
      const firstExport = await exportPixels(1);
      check('渲染 PDF 每页右侧扩展 320pt 批注区域', Math.abs(firstExport.page.view[2] - viewer.pages[0].viewport1.width - 320) < 0.01, `width=${firstExport.page.view[2]}`);
      let highlightPixels = 0;
      for (let y = Math.floor(firstExport.height * 0.1); y < Math.floor(firstExport.height * 0.13); y++) {
        for (let x = Math.floor(viewer.pages[0].viewport1.width * 0.1); x < Math.floor(viewer.pages[0].viewport1.width * 0.6); x++) {
          const at = (y * firstExport.width + x) * 4;
          const r = firstExport.data[at], g = firstExport.data[at + 1], b = firstExport.data[at + 2];
          if (Math.max(r, g, b) - Math.min(r, g, b) > 30) highlightPixels++;
        }
      }
      check('高亮颜色已固化到导出页面', highlightPixels > 20, 'pixels=' + highlightPixels);
      const secondExport = await exportPixels(2);
      let stickyPixels = 0;
      for (let y = Math.floor(secondExport.height * 0.4) - 12; y < Math.floor(secondExport.height * 0.4) + 12; y++) {
        for (let x = Math.floor(viewer.pages[1].viewport1.width * 0.3) - 12; x < Math.floor(viewer.pages[1].viewport1.width * 0.3) + 12; x++) {
          const at = (y * secondExport.width + x) * 4;
          const r = secondExport.data[at], g = secondExport.data[at + 1], b = secondExport.data[at + 2];
          if (r > g + 30 && r > b + 30) stickyPixels++;
        }
      }
      let sidebarTextPixels = 0;
      for (let y = 0; y < secondExport.height; y += 2) {
        for (let x = Math.floor(viewer.pages[1].viewport1.width) + 12; x < secondExport.width; x += 2) {
          const at = (y * secondExport.width + x) * 4;
          if (secondExport.data[at] < 140 && secondExport.data[at + 1] < 140 && secondExport.data[at + 2] < 140) sidebarTextPixels++;
        }
      }
      check('便利贴与侧栏批注文字已固化到导出页面', stickyPixels > 10 && sidebarTextPixels > 20, `sticky=${stickyPixels} sidebar=${sidebarTextPixels}`);
      await renderedDoc.destroy();
    }

    // ---------- 7. 笔记 ----------
    const md = '# 阅读笔记\n\n- Transformer 完全抛弃循环结构\n- **自注意力**是关键\n\n> 后续看 BERT';
    await bridge.updatePaper(attention.id, { notes: md });
    const reloaded = await bridge.getPaper(attention.id);
    check('论文笔记保存与读取', (reloaded.notes || '').includes('自注意力'));
    const { renderMarkdown } = await import('./markdown.js');
    const html = renderMarkdown(reloaded.notes);
    check('Markdown 预览渲染', html.includes('<h1>') && html.includes('<strong>') && html.includes('<blockquote>'), html.slice(0, 120));

    // ---------- 7.5 全局双链笔记工作台 ----------
    const notesWorkspace = ctx.notesWorkspace || window.__pg.notesWorkspace;
    await notesWorkspace.init();
    await notesWorkspace.refresh();
    check('旧论文笔记迁移出主笔记指针', !!reloaded.primaryNoteId);
    check('新入库论文默认没有主笔记', !(await bridge.getPaper(bert.id)).primaryNoteId);
    showView('notes');
    await sleep(120);
    await notesWorkspace.openNote(reloaded.primaryNoteId);
    check('全局笔记中心显示迁移主笔记', state.view === 'notes' && notesWorkspace.currentId === reloaded.primaryNoteId && document.querySelector('#notesList').textContent.includes('阅读笔记'));
    check('笔记库默认筛选当前论文库', notesWorkspace.libraryFilter === state.currentLibraryId && document.querySelector('#notesLibraryFilter').value === state.currentLibraryId && notesWorkspace.visibleNotes().every(note => note.paperIds.some(id => (notesWorkspace.paperById(id)?.libraryIds || []).includes(state.currentLibraryId))));
    check('笔记库移除关联论文筛选', !document.querySelector('#notesPaperFilter') && typeof notesWorkspace.paperFilter === 'undefined');
    const notesSortWrapper = document.querySelector('.notes-list-tools .pw-select-notesSort');
    check('笔记排序位于列表内且使用小图标', !!notesSortWrapper && notesSortWrapper.getBoundingClientRect().width <= 32 && getComputedStyle(notesSortWrapper.querySelector('.pw-select-value')).display === 'none' && !!notesSortWrapper.querySelector('.pw-select-leading'));
    const notesResizer = document.querySelector('#notesBrowserResizer');
    const notesListWidth = () => Math.round(parseFloat(getComputedStyle(document.querySelector('#notesBrowser')).width));
    const notesWidthBefore = notesListWidth();
    notesResizer.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    const notesWidthAfter = notesListWidth();
    check('笔记列表边缘支持调整宽度并保存', notesWidthAfter > notesWidthBefore && Number(localStorage.getItem('pg-notes-sidebar-width')) === notesWidthAfter,
      JSON.stringify({ before: notesWidthBefore, after: notesWidthAfter, saved: localStorage.getItem('pg-notes-sidebar-width') }));
    document.querySelector('#btnNotesBack').click();
    showView('notes');
    await sleep(120);
    check('笔记列表重新打开后保持调整宽度', notesListWidth() === notesWidthAfter);
    notesResizer.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true }));
    const customSortTrigger = document.querySelector('.pw-select-notesSort .pw-select-trigger');
    customSortTrigger.click();
    await sleep(30);
    const customSortMenu = document.querySelector('#' + customSortTrigger.getAttribute('aria-controls'));
    check('统一下拉弹出层具备 Material 配色圆角与选中图标', !customSortMenu.classList.contains('hidden') && parseFloat(getComputedStyle(customSortMenu).borderTopLeftRadius) >= 16 && !!customSortMenu.querySelector('.pw-select-option.selected .ri-check-line'));
    const titleSortIndex = [...document.querySelector('#notesSort').options].findIndex(option => option.value === 'title');
    customSortMenu.querySelector('[data-index="' + titleSortIndex + '"]').click();
    await sleep(30);
    check('统一下拉选择回写原生值与筛选模型', document.querySelector('#notesSort').value === 'title' && notesWorkspace.sort === 'title' && customSortMenu.classList.contains('hidden'));
    document.querySelector('#notesSort').value = 'updated';
    document.querySelector('#notesSort').dispatchEvent(new Event('change'));
    document.querySelector('#btnNotesBack').click();
    check('笔记页可退出并返回论文库', state.view === 'library' && document.querySelector('#libraryView').classList.contains('hidden') === false && document.querySelector('#notesView').classList.contains('hidden'));
    showView('notes');
    await sleep(120);
    await notesWorkspace.openNote(reloaded.primaryNoteId);
    document.querySelector('#btnNewNote').click();
    await sleep(120);
    const globalNoteId = notesWorkspace.currentId;
    check('新建独立笔记', !!globalNoteId && globalNoteId !== reloaded.primaryNoteId && notesWorkspace.currentNote().paperIds.length === 0);
    const overflowNote = await bridge.createNote({ title: 'W'.repeat(180), content: 'https://example.org/' + 'x'.repeat(600), paperIds: [attention.id], tags: [] });
    await notesWorkspace.refresh();
    const overflowCard = document.querySelector('#notesList [data-note-id="' + overflowNote.id + '"]');
    const overflowSnippet = overflowCard && overflowCard.querySelector('.note-list-snippet');
    check('笔记卡片长连续文本不会撑出卡片', !!overflowCard && overflowCard.scrollWidth <= overflowCard.clientWidth + 1 && getComputedStyle(overflowSnippet).overflowWrap === 'anywhere',
      overflowCard && `card=${overflowCard.scrollWidth}/${overflowCard.clientWidth} wrap=${getComputedStyle(overflowSnippet).overflowWrap}`);
    await bridge.deleteNote(overflowNote.id, true);
    const latexNote = await bridge.createNote({ title: '质能关系 $E=mc^2$', content: '核心公式 $E=mc^2$，需要继续推导。', paperIds: [attention.id], tags: [] });
    await notesWorkspace.refresh();
    const latexCard = document.querySelector('#notesList [data-note-id="' + latexNote.id + '"]');
    check('笔记标题与内容概要渲染 LaTeX', !!latexCard?.querySelector('.note-list-title .katex') && !!latexCard?.querySelector('.note-list-snippet .katex') && !latexCard.textContent.includes('$E=mc^2$'),
      latexCard ? latexCard.innerHTML.slice(0, 260) : 'missing');
    await bridge.deleteNote(latexNote.id, true);
    await notesWorkspace.refresh();
    await notesWorkspace.openNote(globalNoteId);
    const noteTitleInput = document.querySelector('#noteEditorMount .note-title-input');
    const noteContentInput = document.querySelector('#noteEditorMount .note-content-input');
    const setNoteSource = async value => {
      if (notesWorkspace.editor.active) notesWorkspace.editor._commitActive();
      notesWorkspace.editor.textarea.value = value;
      notesWorkspace.editor.textarea.dispatchEvent(new Event('input', { bubbles: true }));
      await sleep(70);
    };
    const editNoteLine = async line => {
      const raw = notesWorkspace.editor.textarea.value.split('\n')[line] || '';
      notesWorkspace.editor._showEditor(line, line, raw);
      return notesWorkspace.editor.active.input;
    };
    noteTitleInput.value = '跨论文综述';
    noteTitleInput.dispatchEvent(new Event('input', { bubbles: true }));
    await setNoteSource('# 综述\n\n[[Attention');
    let activeNoteInput = await editNoteLine(2);
    check('单画布当前行显示源码并出现双链补全', !!activeNoteInput && !document.querySelector('#noteEditorMount .note-completion').classList.contains('hidden') && document.querySelectorAll('#noteEditorMount .note-completion-item').length > 0);
    activeNoteInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    check('补全插入稳定笔记 id', noteContentInput.value.includes('[[' + reloaded.primaryNoteId));
    await setNoteSource(noteContentInput.value + '\n@Attention');
    activeNoteInput = await editNoteLine(3);
    await sleep(40);
    activeNoteInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    check('论文提及插入稳定论文 id', noteContentInput.value.includes('[[' + attention.id));
    await setNoteSource(noteContentInput.value + '\n在段落中/');
    activeNoteInput = await editNoteLine(4);
    await sleep(40);
    const commandPopup = document.querySelector('#noteEditorMount .note-completion');
    const commandItems = [...commandPopup.querySelectorAll('.note-completion-item')];
    check('斜杠在段落任意位置触发快捷选单', !commandPopup.classList.contains('hidden') && commandItems.length >= 24);
    check('快捷选单分类分区且宽度收窄', commandPopup.querySelectorAll('.note-completion-group').length >= 5 && commandPopup.getBoundingClientRect().width <= 340,
      JSON.stringify({ groups: commandPopup.querySelectorAll('.note-completion-group').length, width: commandPopup.getBoundingClientRect().width }));
    check('快捷选单直接显示功能与无斜杠指令', commandItems.every(item => !item.querySelector('.note-completion-sub').textContent.includes('/')) && commandItems.some(item => item.querySelector('.note-completion-main').textContent === '待办事项' && item.querySelector('.note-completion-sub').textContent === 'todo'));
    document.execCommand('insertText', false, 'todo');
    await sleep(40);
    activeNoteInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    check('段中斜杠命令自动补全待办', noteContentInput.value.includes('在段落中- [ ]'));
    document.execCommand('insertText', false, '/bold');
    await sleep(40);
    activeNoteInput.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    check('扩充行内指令插入内容并定位光标', noteContentInput.value.includes('**粗体**') && notesWorkspace.editor._caretOffset() === notesWorkspace.editor.active.source.length - 2,
      JSON.stringify({ source: notesWorkspace.editor.active.source, caret: notesWorkspace.editor._caretOffset() }));
    await setNoteSource(noteContentInput.value + '\n\n**即时预览**');
    activeNoteInput = await editNoteLine(6);
    check('编辑当前行保持源码模型', activeNoteInput.value === '**即时预览**');
    check('混合渲染：光标外的内联结构即时渲染', !!document.querySelector('#noteEditorMount .note-live-block.editing strong'));
    notesWorkspace.editor._setCaret(notesWorkspace.editor.active.el, 3);
    await sleep(60);
    check('光标进入内联结构展开为源码', !document.querySelector('#noteEditorMount .note-live-block.editing strong') && document.querySelector('#noteEditorMount .note-live-block.editing').textContent === '**即时预览**');
    const preservedNoteBlock = document.querySelector('#noteEditorMount .note-live-block[data-unit-start="0"]');
    preservedNoteBlock.dataset.testPreserved = 'yes';
    notesWorkspace.editor._commitActive();
    await sleep(80);
    check('离开单行只重渲染当前块并保留其他 DOM', document.querySelector('#noteEditorMount .note-live-block[data-unit-start="0"]') === preservedNoteBlock && preservedNoteBlock.dataset.testPreserved === 'yes');
    const sourceBeforePaste = notesWorkspace.editor.textarea.value;
    activeNoteInput = await editNoteLine(6);
    activeNoteInput.value = '**即时预览**\n额外粘贴行';
    activeNoteInput.dispatchEvent(new Event('input', { bubbles: true }));
    notesWorkspace.editor._commitActive();
    check('多行粘贴重建后续块行号', document.querySelector('#noteEditorMount .note-live-block[data-unit-start="0"]') !== preservedNoteBlock && !!document.querySelector('#noteEditorMount .note-live-block[data-unit-start="7"]'));
    await setNoteSource(sourceBeforePaste);
    check('离开当前行渲染 Markdown 与内链', !!document.querySelector('#noteEditorMount .note-live-preview strong') && !!document.querySelector('#noteEditorMount .note-live-preview [data-note-id]') && !!document.querySelector('#noteEditorMount .note-live-preview [data-paper-id]'));
    // ---------- 连续输入、自动保存焦点与行盒稳定 ----------
    await setNoteSource('# 标题\n\n正文\n\n- 列表\n\n> 引用');
    const stableRows = [];
    for (const line of [0, 2, 4, 6]) {
      const rendered = notesWorkspace.editor._blockElementByStart(line);
      const before = rendered.getBoundingClientRect();
      notesWorkspace.editor._showEditor(line, line, undefined, 0);
      const editing = notesWorkspace.editor.active.el.getBoundingClientRect();
      notesWorkspace.editor._commitActive();
      const settled = notesWorkspace.editor._blockElementByStart(line).getBoundingClientRect();
      stableRows.push({ line, top: editing.top - before.top, height: editing.height - before.height, exitTop: settled.top - before.top, exitHeight: settled.height - before.height });
    }
    check('进入与退出编辑保持行盒位置高度一致', stableRows.every(item => Math.abs(item.top) < 0.1 && Math.abs(item.height) < 0.1 && Math.abs(item.exitTop) < 0.1 && Math.abs(item.exitHeight) < 0.1), JSON.stringify(stableRows));
    await setNoteSource('a');
    notesWorkspace.editor._showEditor(0, 0, 'a', 1);
    const typingEl = notesWorkspace.editor.active.el;
    for (const char of ['b', 'c', 'd', 'e', 'f']) {
      document.execCommand('insertText', false, char);
      await sleep(30);
    }
    check('连续输入按击键顺序追加且光标留在行尾', notesWorkspace.editor.textarea.value === 'abcdef' && notesWorkspace.editor._caretOffset() === 6,
      JSON.stringify({ source: notesWorkspace.editor.textarea.value, caret: notesWorkspace.editor._caretOffset() }));
    const typingRevision = notesWorkspace.editor.current.revision;
    await sleep(1100);
    const autoSavedTyping = await bridge.getNote(globalNoteId);
    check('自动保存不退出编辑或移动光标', notesWorkspace.editor.active?.el === typingEl && typingEl.isContentEditable && document.activeElement === typingEl && notesWorkspace.editor._caretOffset() === 6 && autoSavedTyping.content === 'abcdef' && autoSavedTyping.revision > typingRevision,
      JSON.stringify({ active: !!notesWorkspace.editor.active, focused: document.activeElement === typingEl, caret: notesWorkspace.editor._caretOffset(), saved: autoSavedTyping.content }));
    await setNoteSource('行内 `const x = 1`\n\n```javascript\n// 示例\nconst answer = 42;\nconsole.log(answer);\n```');
    await sleep(80);
    const codeBlock = document.querySelector('#noteEditorMount .md-code-block');
    check('代码块组件包含行号语言与按语言高亮', !!codeBlock && codeBlock.querySelectorAll('.md-code-line-no').length === 3 && codeBlock.querySelector('.md-code-language')?.textContent === 'JavaScript' && !!codeBlock.querySelector('.code-token-comment') && !!codeBlock.querySelector('.code-token-keyword') && !!codeBlock.querySelector('.code-token-number'));
    const inlineCode = document.querySelector('#noteEditorMount .markdown p code');
    const codeThemeBefore = document.documentElement.dataset.theme || 'dark';
    window.__pg.applyTheme('light');
    await sleep(40);
    const inlineLightBackground = getComputedStyle(inlineCode).backgroundColor;
    window.__pg.applyTheme('dark');
    await sleep(40);
    const inlineDarkBackground = getComputedStyle(inlineCode).backgroundColor;
    window.__pg.applyTheme(codeThemeBefore);
    check('行内代码背景区分且兼容明暗主题', inlineLightBackground !== inlineDarkBackground && inlineLightBackground !== 'rgba(0, 0, 0, 0)' && inlineDarkBackground !== 'rgba(0, 0, 0, 0)', `${inlineLightBackground} | ${inlineDarkBackground}`);
    await bridge.selftestShot('code-editor-focus');
    notesWorkspace.editor._showEditor(0, 0, undefined, 0);
    const codeCopyButton = codeBlock.querySelector('.md-code-copy');
    codeCopyButton.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    const copyConfirmed = await waitFor(() => codeCopyButton.classList.contains('copied'), 1500);
    const copiedCode = await navigator.clipboard.readText().catch(() => '剪贴板不可用');
    check('代码块复制保留原始代码且不含行号', copiedCode.replace(/\r\n/g, '\n') === '// 示例\nconst answer = 42;\nconsole.log(answer);' && copyConfirmed && !notesWorkspace.editor.active,
      JSON.stringify({ copiedCode, copyConfirmed, active: notesWorkspace.editor.active?.start ?? null }));
    const staticCodeBlock = document.querySelector('#noteEditorMount .md-code-block');
    const codeUnit = staticCodeBlock.closest('.note-live-block');
    const codeUnitRect = codeUnit.getBoundingClientRect();
    const codeBlockRect = staticCodeBlock.getBoundingClientRect();
    const { borderTopWidth, borderTopColor, borderTopLeftRadius, backgroundColor } = getComputedStyle(staticCodeBlock);
    const codeBlockStyle = { borderTopWidth, borderTopColor, borderTopLeftRadius, backgroundColor };
    codeBlock.querySelector('.md-code-line-content').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    await sleep(40);
    check('点击代码正文进入组件内直接编辑', notesWorkspace.editor.active?.el === codeUnit && !!notesWorkspace.editor.active?.codeEdit && !!codeUnit.querySelector('.md-code-line-content[contenteditable="true"]'));
    const editingCodeBlock = codeUnit.querySelector('.md-code-block');
    const editingUnitRect = codeUnit.getBoundingClientRect();
    const editingBlockRect = editingCodeBlock.getBoundingClientRect();
    const editingBlockStyle = getComputedStyle(editingCodeBlock);
    check('代码块编辑前后尺寸边框与背景一致', Math.abs(editingUnitRect.top - codeUnitRect.top) < 0.1 && Math.abs(editingUnitRect.left - codeUnitRect.left) < 0.1 && Math.abs(editingUnitRect.width - codeUnitRect.width) < 0.1 && Math.abs(editingUnitRect.height - codeUnitRect.height) < 0.1 && Math.abs(editingBlockRect.height - codeBlockRect.height) < 0.1 && parseFloat(editingBlockStyle.borderTopWidth) > 0 && editingBlockStyle.borderTopWidth === codeBlockStyle.borderTopWidth && editingBlockStyle.borderTopColor === codeBlockStyle.borderTopColor && editingBlockStyle.borderTopLeftRadius === codeBlockStyle.borderTopLeftRadius && editingBlockStyle.backgroundColor === codeBlockStyle.backgroundColor,
      JSON.stringify({ before: { top: codeUnitRect.top, unitHeight: codeUnitRect.height, blockHeight: codeBlockRect.height, width: codeBlockStyle.borderTopWidth, radius: codeBlockStyle.borderTopLeftRadius, background: codeBlockStyle.backgroundColor }, after: { top: editingUnitRect.top, unitHeight: editingUnitRect.height, blockHeight: editingBlockRect.height, width: editingBlockStyle.borderTopWidth, radius: editingBlockStyle.borderTopLeftRadius, background: editingBlockStyle.backgroundColor, color: editingBlockStyle.borderTopColor } }));
    notesWorkspace.editor._setCaret(codeUnit, notesWorkspace.editor.active.codeEdit.prefix.length);
    document.execCommand('insertText', false, 'X');
    await sleep(30);
    check('代码正文输入同步源码且不包含行号', notesWorkspace.editor.active?.source === '```javascript\nX// 示例\nconst answer = 42;\nconsole.log(answer);\n```' && notesWorkspace.editor._caretOffset() === notesWorkspace.editor.active.codeEdit.prefix.length + 1,
      JSON.stringify({ source: notesWorkspace.editor.active?.source, caret: notesWorkspace.editor._caretOffset() }));
    codeUnit.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertParagraph', bubbles: true, cancelable: true }));
    await sleep(40);
    const activeCodeUnit = notesWorkspace.editor.active.el;
    const compactCodeLine = activeCodeUnit.querySelector('.md-code-line-content');
    check('代码块回车新增代码行且行距为 1', notesWorkspace.editor.active?.codeEdit.content === 'X\n// 示例\nconst answer = 42;\nconsole.log(answer);' && activeCodeUnit.querySelectorAll('.md-code-line').length === 4 && Math.abs(parseFloat(getComputedStyle(compactCodeLine).lineHeight) / parseFloat(getComputedStyle(compactCodeLine).fontSize) - 1) < 0.01 && Math.abs(compactCodeLine.getBoundingClientRect().height - 12) < 0.1 && getComputedStyle(compactCodeLine).fontSize === '12px' && getComputedStyle(compactCodeLine).letterSpacing === 'normal' && getComputedStyle(compactCodeLine).marginTop === '0px',
      JSON.stringify({ content: notesWorkspace.editor.active?.codeEdit.content, lineHeight: compactCodeLine && getComputedStyle(compactCodeLine).lineHeight, height: compactCodeLine.getBoundingClientRect().height }));
    const focusedCodeRow = document.activeElement.closest('.md-code-line');
    check('当前代码行高亮与行高一致', !!focusedCodeRow && Math.abs(focusedCodeRow.getBoundingClientRect().height - parseFloat(getComputedStyle(compactCodeLine).lineHeight)) < 0.01 && getComputedStyle(focusedCodeRow).backgroundColor !== 'rgba(0, 0, 0, 0)',
      JSON.stringify({ height: focusedCodeRow?.getBoundingClientRect().height, lineHeight: getComputedStyle(compactCodeLine).lineHeight, background: focusedCodeRow && getComputedStyle(focusedCodeRow).backgroundColor }));
    const codePrefixLength = notesWorkspace.editor.active.codeEdit.prefix.length;
    notesWorkspace.editor._setCodeCaret(activeCodeUnit, codePrefixLength + 3);
    activeCodeUnit.querySelector('.md-code-line-content[contenteditable="true"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    const codeCaretUp = notesWorkspace.editor._caretOffset();
    activeCodeUnit.querySelector('.md-code-line-content[contenteditable="true"]').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    check('代码块内上下移动光标并保留目标列', codeCaretUp === codePrefixLength + 1 && notesWorkspace.editor._caretOffset() === codePrefixLength + 3 && notesWorkspace.editor.active.codeEdit.content === 'X\n// 示例\nconst answer = 42;\nconsole.log(answer);',
      JSON.stringify({ up: codeCaretUp, down: notesWorkspace.editor._caretOffset(), prefix: codePrefixLength }));
    notesWorkspace.editor._commitActive();
    await setNoteSource('A `code` B');
    notesWorkspace.editor._showEditor(0, 0, undefined, 2);
    const inlineEditEl = notesWorkspace.editor.active.el;
    inlineEditEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    await sleep(30);
    check('方向键从左侧进入 inline code 且不退出行编辑', notesWorkspace.editor.active?.el === inlineEditEl && notesWorkspace.editor._caretOffset() === 3 && notesWorkspace.editor.active.expandedIndex >= 0 && inlineEditEl.isContentEditable);
    inlineEditEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    await sleep(30);
    check('方向键从左侧移出 inline code 后保持行编辑', notesWorkspace.editor.active?.el === inlineEditEl && notesWorkspace.editor._caretOffset() === 2 && notesWorkspace.editor.active.units.some(unit => unit.kind === 'code' && unit.rendered) && inlineEditEl.isContentEditable);
    notesWorkspace.editor._setCaret(inlineEditEl, 8);
    inlineEditEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    await sleep(30);
    check('方向键从右侧进入 inline code 且不退出编辑行', notesWorkspace.editor.active?.el === inlineEditEl && notesWorkspace.editor._caretOffset() === 7 && notesWorkspace.editor.active.expandedIndex >= 0 && inlineEditEl.isContentEditable);
    inlineEditEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    await sleep(30);
    check('方向键从右侧移出 inline code 后保持行编辑', notesWorkspace.editor.active?.el === inlineEditEl && notesWorkspace.editor._caretOffset() === 8 && notesWorkspace.editor.active.units.some(unit => unit.kind === 'code' && unit.rendered) && inlineEditEl.isContentEditable);
    document.execCommand('insertText', false, 'X');
    await sleep(30);
    check('方向键右移出行内代码后写入正常文本', notesWorkspace.editor.active?.source === 'A `code`X B', notesWorkspace.editor.active?.source);
    notesWorkspace.editor._setCaret(notesWorkspace.editor.active.el, 2);
    await sleep(30);
    document.execCommand('insertText', false, 'Y');
    await sleep(30);
    check('方向键左移出行内代码后写入正常文本', notesWorkspace.editor.active?.source === 'A Y`code`X B', notesWorkspace.editor.active?.source);
    await setNoteSource('末尾 `code`');
    notesWorkspace.editor._showEditor(0, 0, undefined, 8);
    const endInlineEl = notesWorkspace.editor.active.el;
    endInlineEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    await sleep(30);
    const endInlineSelection = window.getSelection();
    const endInlineCaretOutside = endInlineSelection.anchorNode === endInlineEl && endInlineSelection.anchorOffset === endInlineEl.childNodes.length;
    check('行尾 inline code 移出后光标保留在行尾', notesWorkspace.editor.active?.el === endInlineEl && notesWorkspace.editor._caretOffset() === 9 && notesWorkspace.editor.active.source === '末尾 `code`' && endInlineCaretOutside,
      JSON.stringify({ caret: notesWorkspace.editor._caretOffset(), anchor: endInlineSelection.anchorNode?.nodeName, offset: endInlineSelection.anchorOffset, children: endInlineEl.childNodes.length }));
    endInlineEl.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    await sleep(30);
    check('行尾 inline code 再次右移不跳到其他行', notesWorkspace.editor.active?.el === endInlineEl && notesWorkspace.editor._caretOffset() === 9 && notesWorkspace.editor.active.source === '末尾 `code`');
    document.execCommand('insertText', false, 'Z');
    await sleep(30);
    check('行尾 inline code 移出后输入普通文本', notesWorkspace.editor.active?.source === '末尾 `code`Z' && notesWorkspace.editor._caretOffset() === 10 && notesWorkspace.editor.active.units.at(-1)?.kind === 'text',
      JSON.stringify({ source: notesWorkspace.editor.active?.source, caret: notesWorkspace.editor._caretOffset(), last: notesWorkspace.editor.active?.units.at(-1)?.kind }));
    await setNoteSource('上行 `code`\n\n下行 text');
    notesWorkspace.editor._showEditor(0, 0, undefined, 4);
    notesWorkspace.editor.active.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    await sleep(30);
    check('方向键向下从 inline code 移到下一行', notesWorkspace.editor.active?.start === 2 && notesWorkspace.editor.active.source === '下行 text' && notesWorkspace.editor._caretOffset() === 4,
      JSON.stringify({ start: notesWorkspace.editor.active?.start, source: notesWorkspace.editor.active?.source, caret: notesWorkspace.editor._caretOffset() }));
    notesWorkspace.editor.active.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true, cancelable: true }));
    await sleep(30);
    check('方向键向上返回原 inline code 位置', notesWorkspace.editor.active?.start === 0 && notesWorkspace.editor.active.source === '上行 `code`' && notesWorkspace.editor._caretOffset() === 4 && notesWorkspace.editor.active.expandedIndex >= 0,
      JSON.stringify({ start: notesWorkspace.editor.active?.start, caret: notesWorkspace.editor._caretOffset() }));
    await setNoteSource(sourceBeforePaste);
    const beforeUndo = notesWorkspace.editor.textarea.value;
    activeNoteInput = await editNoteLine(6);
    activeNoteInput.value = '撤销验证临时文本';
    activeNoteInput.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(40);
    notesWorkspace.editor.active.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
    await sleep(80);
    check('Ctrl+Z 撤销上一次编辑', notesWorkspace.editor.textarea.value === beforeUndo);
    check('撤销后光标回到被编辑的块', !!notesWorkspace.editor.active && notesWorkspace.editor.active.start === 6);
    notesWorkspace.editor.active.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'y', ctrlKey: true, bubbles: true }));
    await sleep(80);
    check('Ctrl+Y 重做刚才的编辑', notesWorkspace.editor.textarea.value.includes('撤销验证临时文本'));
    await setNoteSource(beforeUndo);
    // ---------- 跨块拖选删除 ----------
    await setNoteSource('第一段 AAA\n\n第二段 BBB\n\n第三段 CCC');
    const blockA = document.querySelector('#noteEditorMount .note-live-block[data-unit-start="0"]');
    const blockC = document.querySelector('#noteEditorMount .note-live-block[data-unit-start="4"]');
    window.getSelection().setBaseAndExtent(blockA.querySelector('p').firstChild, 3, blockC.querySelector('p').firstChild, 2);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
    await sleep(60);
    check('跨块拖选删除合并首尾内容', notesWorkspace.editor.textarea.value === '第一段段 CCC');
    notesWorkspace.editor._undo();
    await sleep(60);
    check('撤销跨块删除', notesWorkspace.editor.textarea.value.includes('第二段 BBB'));
    // ---------- 跨块剪切 ----------
    notesWorkspace.editor._commitActive();
    const blockA2 = document.querySelector('#noteEditorMount .note-live-block[data-unit-start="0"]');
    const blockC2 = document.querySelector('#noteEditorMount .note-live-block[data-unit-start="4"]');
    window.getSelection().setBaseAndExtent(blockA2.querySelector('p').firstChild, 3, blockC2.querySelector('p').firstChild, 2);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'x', ctrlKey: true, bubbles: true }));
    await sleep(60);
    check('跨块剪切删除选中内容', notesWorkspace.editor.textarea.value === '第一段段 CCC');
    const clipText = await navigator.clipboard.readText().catch(() => '剪贴板不可用');
    check('剪切内容进入剪贴板', clipText.includes('AAA') || clipText === '剪贴板不可用', clipText.slice(0, 40));
    await setNoteSource(beforeUndo);
    // ---------- 行首退格退标记 ----------
    await setNoteSource('# 标题\n\n正文');
    notesWorkspace.editor._showEditor(0, 0, '# 标题', 0);
    notesWorkspace.editor.active.el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'deleteContentBackward', bubbles: true, cancelable: true }));
    await sleep(60);
    check('行首退格先退标题标记', notesWorkspace.editor.textarea.value === '标题\n\n正文');
    // ---------- 选中自动包裹 ----------
    notesWorkspace.editor._showEditor(0, 0, undefined, 2);
    const wrapEl = notesWorkspace.editor.active.el;
    const wrapText = (() => { const w = document.createTreeWalker(wrapEl, NodeFilter.SHOW_TEXT); return w.nextNode(); })();
    window.getSelection().setBaseAndExtent(wrapText, 0, wrapText, 2);
    wrapEl.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertText', data: '*', bubbles: true, cancelable: true }));
    await sleep(60);
    check('选中输入星号自动包裹', notesWorkspace.editor.textarea.value.startsWith('*标题*'));
    await setNoteSource(beforeUndo);
    // ---------- Esc 两段选择 ----------
    await setNoteSource('一段内容');
    notesWorkspace.editor._showEditor(0, 0, '一段内容', 2);
    notesWorkspace.editor.active.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(40);
    const escSel = window.getSelection();
    check('Esc 第一段选中块内容', !escSel.isCollapsed && escSel.toString() === '一段内容', escSel.toString());
    notesWorkspace.editor.active.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(40);
    check('Esc 第二段退出编辑', !notesWorkspace.editor.active);
    // ---------- Shift+向下 跨块扩选 ----------
    await setNoteSource('第一行 AA\n\n第二行 BB');
    notesWorkspace.editor._showEditor(0, 0, '第一行 AA', 2);
    notesWorkspace.editor.active.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', shiftKey: true, bubbles: true }));
    await sleep(40);
    const shiftSel = window.getSelection().toString();
    const shiftSelObj = window.getSelection();
    check('Shift+向下跨块扩选', shiftSel.includes(' AA') && shiftSel.includes('第二'), JSON.stringify(shiftSel) + '|a=' + (shiftSelObj.anchorNode && shiftSelObj.anchorNode.nodeName + '@' + shiftSelObj.anchorOffset) + '|f=' + (shiftSelObj.focusNode && shiftSelObj.focusNode.nodeName + '@' + shiftSelObj.focusOffset));
    // ---------- 连续回车与双击创建空行 ----------
    await setNoteSource('一行');
    notesWorkspace.editor._showEditor(0, 0, '一行', 2);
    const enterLineTops = [];
    for (let i = 0; i < 3; i++) {
      notesWorkspace.editor.active.el.dispatchEvent(new InputEvent('beforeinput', { inputType: 'insertParagraph', bubbles: true, cancelable: true }));
      await sleep(20);
      enterLineTops.push(notesWorkspace.editor.active ? notesWorkspace.editor.active.el.getBoundingClientRect().top : null);
    }
    check('连续回车每次只新增一个空行', notesWorkspace.editor.textarea.value === '一行\n\n\n' && notesWorkspace.editor.active?.start === 3, JSON.stringify({ source: notesWorkspace.editor.textarea.value, active: notesWorkspace.editor.active?.start }));
    check('连续回车光标逐行下移', enterLineTops.every((top, index) => index === 0 || top > enterLineTops[index - 1] + 10), JSON.stringify(enterLineTops));
    notesWorkspace.editor._commitActive();
    await sleep(60);
    const firstBlank = notesWorkspace.editor._blockElementByStart(1);
    check('提交后空行不消失且保留可视高度', notesWorkspace.editor.textarea.value === '一行\n\n\n' && !!firstBlank && firstBlank.getBoundingClientRect().height >= 20, firstBlank ? firstBlank.getBoundingClientRect().height : 'missing');
    await setNoteSource('一行');
    const lastNonEmpty = document.querySelector('#noteEditorMount .note-live-block:not(.note-live-empty)');
    const lastRect = lastNonEmpty.getBoundingClientRect();
    const lineH = parseFloat(getComputedStyle(lastNonEmpty).lineHeight) || 20;
    const blankClick = { clientY: lastRect.bottom + lineH * 4, clientX: lastRect.left + 10, button: 0 };
    for (let detail = 1; detail <= 2; detail++) {
      const target = document.elementFromPoint(blankClick.clientX, blankClick.clientY) || document.querySelector('#noteEditorMount .note-live-preview');
      for (const type of ['mousedown', 'mouseup', 'click']) target.dispatchEvent(new MouseEvent(type, { ...blankClick, bubbles: true, cancelable: true, detail }));
      if (detail === 2) target.dispatchEvent(new MouseEvent('dblclick', { ...blankClick, bubbles: true, cancelable: true, detail }));
      await sleep(30);
    }
    const doubleClickLines = notesWorkspace.editor.textarea.value.split('\n');
    check('双击末尾空白创建到点击行的空行', doubleClickLines.length === 5 && !!notesWorkspace.editor.active, doubleClickLines.length);
    check('双击光标落在点击位置的真实空行', notesWorkspace.editor.active?.start === 4 && notesWorkspace.editor.active?.start === doubleClickLines.length - 1, JSON.stringify({ active: notesWorkspace.editor.active?.start, lines: doubleClickLines.length }));
    await setNoteSource(beforeUndo);
    // ---------- 查找替换 ----------
    await setNoteSource('苹果 香蕉\n\n香蕉 苹果');
    notesWorkspace.editor.root.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }));
    check('Ctrl+F 打开查找栏', !document.querySelector('#noteEditorMount .note-findbar').classList.contains('hidden'));
    const findInput = document.querySelector('#noteEditorMount .nf-input');
    findInput.value = '香蕉';
    findInput.dispatchEvent(new Event('input', { bubbles: true }));
    await sleep(60);
    check('查找计数并高亮首个匹配', document.querySelector('#noteEditorMount .nf-count').textContent === '1/2' && window.getSelection().toString() === '香蕉');
    document.querySelector('#noteEditorMount [data-nf="next"]').click();
    await sleep(60);
    check('下一个匹配跳到第二处', document.querySelector('#noteEditorMount .nf-count').textContent === '2/2' && window.getSelection().toString() === '香蕉');
    document.querySelector('#noteEditorMount .nf-replace').value = '橙子';
    document.querySelector('#noteEditorMount [data-nf="replaceAll"]').click();
    await sleep(60);
    check('全部替换', notesWorkspace.editor.textarea.value === '苹果 橙子\n\n橙子 苹果', notesWorkspace.editor.textarea.value);
    document.querySelector('#noteEditorMount [data-nf="close"]').click();
    // ---------- 链接编辑弹层 ----------
    await setNoteSource('参见 [旧文字](https://example.com/a)');
    notesWorkspace.editor._showEditor(0, 0, undefined, 2);
    await sleep(40);
    const linkSpan = document.querySelector('#noteEditorMount .note-live-block.editing .md-link');
    check('编辑态链接渲染', !!linkSpan);
    linkSpan.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await sleep(40);
    check('点击链接弹出编辑器', !!document.querySelector('.note-link-pop'), JSON.stringify({
      active: !!notesWorkspace.editor.active,
      units: (notesWorkspace.editor.active?.units || []).map(u => u.kind).join(','),
      wrap: linkSpan.closest('[data-u]')?.dataset.u ?? null,
      pop: !!notesWorkspace.editor.linkPop,
    }));
    document.querySelector('.note-link-pop .nl-text').value = '新文字';
    document.querySelector('.note-link-pop .nl-url').value = 'https://example.com/b';
    document.querySelector('.note-link-pop .nl-url').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await sleep(60);
    check('链接编辑器回写文字与地址', notesWorkspace.editor.textarea.value.includes('[新文字](https://example.com/b)'));
    // ---------- 图片粘贴 ----------
    await setNoteSource('');
    notesWorkspace.editor._showEditor(1, 1, '', 0);
    const imgCanvas = document.createElement('canvas');
    imgCanvas.width = 8;
    imgCanvas.height = 8;
    imgCanvas.getContext('2d').fillStyle = '#f00';
    imgCanvas.getContext('2d').fillRect(0, 0, 8, 8);
    const imgBlob = await new Promise(resolve => imgCanvas.toBlob(resolve, 'image/png'));
    const imgFile = new File([imgBlob], 'test.png', { type: 'image/png' });
    const dt = new DataTransfer();
    dt.items.add(imgFile);
    const pasteEvent = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(pasteEvent, 'clipboardData', { value: dt });
    notesWorkspace.editor.active.el.dispatchEvent(pasteEvent);
    for (let i = 0; i < 30 && !notesWorkspace.editor.textarea.value.includes('data:image'); i++) await sleep(100);
    check('粘贴图片写入 data URL 图片行', notesWorkspace.editor.textarea.value.includes('![image](data:image'));
    const imgEl = document.querySelector('#noteEditorMount .note-live-block img');
    check('图片渲染显示', !!imgEl);
    imgEl.closest('.note-live-block').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await sleep(60);
    check('图片原子选中', !!notesWorkspace.editor.active?.atomic);
    const imageWidthRange = document.querySelector('#noteEditorMount .note-media-tools input[type="range"]');
    imageWidthRange.value = '55';
    imageWidthRange.dispatchEvent(new Event('input', { bubbles: true }));
    check('图片宽度调整写入 Markdown', notesWorkspace.editor.active?.source.includes('"width=55%"') && imgEl.style.width === '55%' && document.querySelector('#noteEditorMount .note-media-tools output').textContent === '55%', notesWorkspace.editor.active?.source.slice(0, 60));
    notesWorkspace.editor._commitActive();
    await sleep(60);
    check('图片宽度重新渲染后保持', document.querySelector('#noteEditorMount .note-live-block img')?.style.width === '55%' && notesWorkspace.editor.textarea.value.includes('"width=55%"'));
    document.querySelector('#noteEditorMount .note-live-block img').closest('.note-live-block').dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }));
    await sleep(40);
    notesWorkspace.editor.active.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true }));
    await sleep(60);
    check('图片原子删除', !notesWorkspace.editor.textarea.value.includes('data:image'), JSON.stringify({
      value: notesWorkspace.editor.textarea.value.slice(0, 40),
      active: notesWorkspace.editor.active && { atomic: notesWorkspace.editor.active.atomic, start: notesWorkspace.editor.active.start, end: notesWorkspace.editor.active.end },
    }));
    await setNoteSource('```mermaid\nflowchart LR\n  A --> B\n```');
    await waitFor(() => document.querySelector('#noteEditorMount .md-mermaid[data-mermaid-state="done"] svg'), 5000);
    const diagramOutput = document.querySelector('#noteEditorMount .md-mermaid-output');
    const defaultDiagramSvg = diagramOutput.querySelector('svg');
    check('未调整时 Mermaid 保持原始尺寸', defaultDiagramSvg.getBoundingClientRect().width < diagramOutput.clientWidth && defaultDiagramSvg.getBoundingClientRect().height > 0,
      JSON.stringify({ svg: defaultDiagramSvg.getBoundingClientRect().width, container: diagramOutput.clientWidth }));
    diagramOutput.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, cancelable: true }));
    const diagramWidthRange = document.querySelector('#noteEditorMount .note-media-tools input[type="range"]');
    diagramWidthRange.value = '65';
    diagramWidthRange.dispatchEvent(new Event('input', { bubbles: true }));
    check('Mermaid 图表宽度调整写入围栏', notesWorkspace.editor.textarea.value.startsWith('```mermaid 65%') && diagramOutput.style.width === '65%' && diagramOutput.parentElement.dataset.noteWidth === '65%', notesWorkspace.editor.textarea.value.split('\n')[0]);
    await setNoteSource('```mermaid 65%\nflowchart LR\n  A --> B\n```');
    await waitFor(() => document.querySelector('#noteEditorMount .md-mermaid[data-mermaid-state="done"] svg'), 5000);
    const resizedDiagramOutput = document.querySelector('#noteEditorMount .md-mermaid-output');
    check('Mermaid 图表宽度重新渲染后保持', resizedDiagramOutput.style.width === '65%' && Math.abs(resizedDiagramOutput.querySelector('svg').getBoundingClientRect().width - resizedDiagramOutput.clientWidth) < 1);
    await setNoteSource(beforeUndo);
    check('不再提供编辑分屏预览模式切换', !document.querySelector('#noteEditorMount .note-view-modes') && notesWorkspace.editor.mode === 'live');
    await notesWorkspace.flush();
    check('独立笔记自动保存与修订递增', (await bridge.getNote(globalNoteId)).revision > 1 && (await bridge.getNote(globalNoteId)).title === '跨论文综述');
    document.querySelector('[data-add-paper]').click();
    await sleep(40);
    const paperPicker = document.querySelector('.note-picker-modal');
    const paperPickerInput = paperPicker.querySelector('input');
    paperPickerInput.value = 'BERT';
    paperPickerInput.dispatchEvent(new Event('input', { bubbles: true }));
    paperPicker.querySelector('[data-id="' + bert.id + '"]').click();
    await sleep(120);
    check('已有笔记关联另一篇论文', (await bridge.getNote(globalNoteId)).paperIds.includes(bert.id));
    document.querySelector('[data-primary-paper="' + bert.id + '"]').click();
    await sleep(120);
    check('设为主笔记同步旧论文字段', (await bridge.getPaper(bert.id)).primaryNoteId === globalNoteId && (await bridge.getPaper(bert.id)).notes.includes('即时预览'));
    document.querySelector('[data-unlink-paper="' + bert.id + '"]').click();
    await sleep(120);
    check('解除关联不删除笔记正文', !(await bridge.getNote(globalNoteId)).paperIds.includes(bert.id) && (await bridge.getNote(globalNoteId)).content.includes('即时预览'));
    await notesWorkspace.openNote(reloaded.primaryNoteId);
    check('反向链接指向独立综述', !!document.querySelector('#noteContextPanel [data-open-note="' + globalNoteId + '"]'));
    await notesWorkspace.openNote(globalNoteId);
    const conflictRevision = notesWorkspace.editor.current.revision;
    notesWorkspace.editor.textarea.value = '本地冲突草稿';
    notesWorkspace.editor.textarea.dispatchEvent(new Event('input', { bubbles: true }));
    await bridge.updateNote(globalNoteId, { content: '外部冲突版本', revision: conflictRevision });
    await notesWorkspace.refresh();
    check('外部修改产生冲突且保留本地草稿', !document.querySelector('#noteEditorMount .note-conflict').classList.contains('hidden') && notesWorkspace.editor.textarea.value === '本地冲突草稿');
    document.querySelector('#noteEditorMount [data-conflict="mine"]').click();
    await sleep(120);
    await notesWorkspace.flush();
    check('明确保留我的版本后才覆盖外部内容', (await bridge.getNote(globalNoteId)).content === '本地冲突草稿');
    const noteDeletion = notesWorkspace.deleteCurrent(false);
    await sleep(60);
    check('笔记删除复用应用内确认弹窗', !document.querySelector('#confirmModal').classList.contains('hidden'));
    document.querySelector('#confirmGo').click();
    await noteDeletion;
    await notesWorkspace.openNote(globalNoteId);
    check('最近删除保留笔记与恢复入口', !!(await bridge.getNote(globalNoteId)).deletedAt && !!document.querySelector('[data-note-action="restore"]'));
    document.querySelector('[data-note-action="restore"]').click();
    await sleep(120);
    check('恢复最近删除笔记', (await bridge.getNote(globalNoteId)).deletedAt === null);
    await notesWorkspace.openPaper(attention.id, 2);
    await sleep(200);
    check('笔记页码链接打开对应 PDF 页', state.view === 'reader' && state.readerPaperId === attention.id && window.__pg.viewer.visiblePageNum() === 2);
    document.querySelector('#btnBackLib').click();
    await sleep(120);
    check('从论文返回原笔记工作流', state.view === 'notes');
    await openReader(attention.id);
    const evidenceDoc = window.__pg.viewer.doc;
    window.__pg.viewer._boundPopup = { text: 'Self-attention is the key evidence.', pageNum: 1, quads: [] };
    document.querySelector('#selToNote').click();
    await sleep(250);
    const evidenceAnnotation = window.__pg.viewer.annotations.find(annotation => annotation.text === 'Self-attention is the key evidence.');
    check('引用选文会创建可复用高亮与证据 ID', !!evidenceAnnotation && notesWorkspace.editor.textarea.value.includes('#ann=' + evidenceAnnotation.id));
    check('证据摘录保留原文快照', notesWorkspace.editor.textarea.value.includes('Self-attention is the key evidence.'));
    window.__pg.viewer._boundPopup = { text: 'Follow-up evidence for writing.', pageNum: 1, quads: [] };
    document.querySelector('#selToNoteWrite').click();
    await sleep(250);
    check('引用并续写自动聚焦证据后的想法行', !!notesWorkspace.editor.active && notesWorkspace.editor.active.input.isConnected && notesWorkspace.editor.textarea.value.includes('Follow-up evidence for writing.'));
    notesWorkspace.editor.active.input.value = '我的判断：这个方法值得复用。';
    notesWorkspace.editor.active.input.dispatchEvent(new Event('input', { bubbles: true }));
    notesWorkspace.editor._commitActive();
    check('续写想法与原文证据分开保存', notesWorkspace.editor.textarea.value.includes('我的判断：这个方法值得复用。'));
    await notesWorkspace.flush();
    await sleep(100);
    check('点击高亮可定位笔记证据块', await notesWorkspace.revealAnnotation(attention.id, evidenceAnnotation.id) && !!document.querySelector('#readerNoteEditorMount .note-evidence-active'));
    const evidenceLink = document.querySelector('#readerNoteEditorMount [data-annotation-id="' + evidenceAnnotation.id + '"]');
    evidenceLink.click();
    await sleep(450);
    check('笔记证据回跳复用当前 PDF 与准确批注', state.view === 'reader' && window.__pg.viewer.doc === evidenceDoc && notesWorkspace.readerPaperId === attention.id);
    await setNoteSource('拖拽前\n\n拖拽后');
    const dragTextSpan = document.createElement('span');
    dragTextSpan.textContent = 'Dragged evidence A';
    dragTextSpan.style.cssText = 'left:100px;top:500px;font:12px Arial;transform:none;';
    window.__pg.viewer.pages[0].textLayerEl.appendChild(dragTextSpan);
    const dragSelectionRange = document.createRange();
    dragSelectionRange.selectNodeContents(dragTextSpan);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(dragSelectionRange);
    const evidenceDragData = new DataTransfer();
    window.__pg.viewer._onTextDragStart({ dataTransfer: evidenceDragData });
    const blankDropBlock = document.querySelector('#readerNoteEditorMount .note-live-block[data-unit-start="1"]');
    const blankDropRect = blankDropBlock.getBoundingClientRect();
    const blankDropPoint = { clientX: blankDropRect.left + 24, clientY: blankDropRect.top + blankDropRect.height / 2, bubbles: true, cancelable: true };
    blankDropBlock.dispatchEvent(new DragEvent('dragover', { ...blankDropPoint, dataTransfer: evidenceDragData }));
    blankDropBlock.dispatchEvent(new DragEvent('drop', { ...blankDropPoint, dataTransfer: evidenceDragData }));
    await waitFor(() => notesWorkspace.editor.textarea.value.includes('Dragged evidence A'), 2500);
    const draggedAnnotationA = window.__pg.viewer.annotations.find(annotation => annotation.text === 'Dragged evidence A');
    check('论文选文拖入已有空行创建黄色高亮引用', !!draggedAnnotationA && draggedAnnotationA.color === '#ffe74a' && draggedAnnotationA.quads.length > 0 && notesWorkspace.editor.textarea.value.startsWith('拖拽前\n> Dragged evidence A\n> — [[' + attention.id + '#ann=' + draggedAnnotationA.id + '|') && notesWorkspace.editor.textarea.value.endsWith('\n拖拽后'),
      JSON.stringify({ color: draggedAnnotationA?.color, source: notesWorkspace.editor.textarea.value.slice(0, 260) }));
    await setNoteSource('前面文字后面文字');
    notesWorkspace.editor._showEditor(0, 0, undefined, 4);
    const textDropPoint = notesWorkspace.editor._domPointAtOffset(notesWorkspace.editor.active.el, 4);
    const textDropRange = document.createRange();
    textDropRange.setStart(textDropPoint.node, textDropPoint.offset);
    const textDropRect = textDropRange.getBoundingClientRect();
    dragTextSpan.textContent = 'Dragged evidence B';
    const secondDragSelection = document.createRange();
    secondDragSelection.selectNodeContents(dragTextSpan);
    window.getSelection().removeAllRanges();
    window.getSelection().addRange(secondDragSelection);
    const secondDragData = new DataTransfer();
    window.__pg.viewer._onTextDragStart({ dataTransfer: secondDragData });
    const textDropBlock = document.querySelector('#readerNoteEditorMount .note-live-block[data-unit-start="0"]');
    const textDragEvent = { clientX: textDropRect.left + 0.2, clientY: textDropRect.top + textDropRect.height / 2, bubbles: true, cancelable: true, dataTransfer: secondDragData };
    textDropBlock.dispatchEvent(new DragEvent('dragover', textDragEvent));
    textDropBlock.dispatchEvent(new DragEvent('drop', textDragEvent));
    await waitFor(() => notesWorkspace.editor.textarea.value.includes('Dragged evidence B'), 2500);
    const draggedAnnotationB = window.__pg.viewer.annotations.find(annotation => annotation.text === 'Dragged evidence B');
    check('非空段落中间拖入时插入引用空行并保留前后文字', !!draggedAnnotationB && draggedAnnotationB.color === '#ffe74a' && notesWorkspace.editor.textarea.value.startsWith('前面文字\n> Dragged evidence B\n> — [[' + attention.id + '#ann=' + draggedAnnotationB.id + '|') && notesWorkspace.editor.textarea.value.endsWith('\n后面文字'),
      notesWorkspace.editor.textarea.value.slice(0, 320));
    check('拖拽证据链接可回到对应黄色高亮', !!document.querySelector('#readerNoteEditorMount [data-annotation-id="' + draggedAnnotationB?.id + '"]'));
    dragTextSpan.remove();
    await setNoteSource('第一行\n\n第二行');
    notesWorkspace.editor._showEditor(0, 0, undefined, 1);
    const readerScrollBeforeNoteKey = document.querySelector('#pdfScroll').scrollTop;
    notesWorkspace.editor.active.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
    await sleep(40);
    check('笔记光标激活时方向键不移动论文', notesWorkspace.editor.active?.source === '第二行' && notesWorkspace.editor._caretOffset() === 1 && document.querySelector('#pdfScroll').scrollTop === readerScrollBeforeNoteKey,
      JSON.stringify({ source: notesWorkspace.editor.active?.source, caret: notesWorkspace.editor._caretOffset(), scroll: document.querySelector('#pdfScroll').scrollTop }));
    await window.__pg.viewer.jumpToPage(1, 'auto');
    document.querySelector('#pdfScroll').dispatchEvent(new PointerEvent('pointerdown', { button: 0, bubbles: true, cancelable: true }));
    document.querySelector('#pdfScroll').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    await waitFor(() => window.__pg.viewer.visiblePageNum() === 2, 3000);
    check('点击论文后退出笔记编辑并响应论文方向键', !notesWorkspace.editor.active && document.activeElement === document.querySelector('#pdfScroll') && window.__pg.viewer.visiblePageNum() === 2);
    const oldPanelWidth = parseInt(document.querySelector('#readerPanel').style.flexBasis, 10);
    document.querySelector('#readerPanelResizer').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    check('论文与笔记宽度可用键盘调整并记忆', parseInt(document.querySelector('#readerPanel').style.flexBasis, 10) !== oldPanelWidth && !!localStorage.getItem('pg-reader-panel-width'));
    check('阅读器笔记页只显示论文主笔记', notesWorkspace.currentId === reloaded.primaryNoteId && notesWorkspace.location === 'reader');
    check('阅读器笔记页无工具栏与笔记切换列表', !document.querySelector('#tab-notes .reader-notes-toolbar') && !document.querySelector('#readerLinkedNotes'));
    await openReader(bert.id);
    await sleep(150);
    check('无主笔记论文显示创建按钮', !document.querySelector('#readerNotesEmpty').classList.contains('hidden'));
    document.querySelector('#readerCreateNote').click();
    await sleep(250);
    const bertCreatedPaper = await bridge.getPaper(bert.id);
    const bertCreated = bertCreatedPaper.primaryNoteId ? await bridge.getNote(bertCreatedPaper.primaryNoteId) : null;
    check('点击创建「阅读笔记 | 标题」主笔记', !!bertCreated && bertCreated.title.includes('阅读笔记 |') && notesWorkspace.currentId === bertCreated.id);
    showView('notes');
    await sleep(120);
    await notesWorkspace.openNote(globalNoteId);
    notesWorkspace.editor.titleInput.value = 'Transformer 研究综述';
    notesWorkspace.editor.titleInput.dispatchEvent(new Event('input', { bubbles: true }));
    await setNoteSource('# Transformer 研究综述\n\n## 核心脉络\n\n- 自注意力取代循环结构\n- 位置编码保留序列信息\n- [x] 对照原始论文证据\n\n| 模块 | 作用 |\n| --- | --- |\n| Attention | 建模依赖 |\n\n$E=mc^2$\n\n```mermaid\nflowchart LR\n  A[证据] --> B[笔记]\n```\n\n<details>\n<summary>证据细节</summary>\n<span style="position:fixed;background-image:url(javascript:alert(1));color:red">安全 HTML</span>\n<img src="x" onerror="alert(1)">\n<script>alert(1)</script>\n</details>\n\n跨论文结论[^1]\n\n[^1]: 需要回到原文核对。\n\n参见 [[' + reloaded.primaryNoteId + '|Attention 精读笔记]] 与 [[' + attention.id + '#page=1|原始论文 · 第 1 页]]。');
    for (let i = 0; i < 50; i++) {
      const diagram = document.querySelector('#noteEditorMount .md-mermaid');
      if (diagram && diagram.dataset.mermaidState !== 'pending') break;
      await sleep(200);
    }
    check('单画布渲染 LaTeX 公式', !!document.querySelector('#noteEditorMount .katex'));
    check('LaTeX 上下标保留定位样式', [...document.querySelectorAll('#noteEditorMount .katex [style]')].some(element => element.style.top || element.style.position === 'relative'));
    check('单画布渲染 Markdown 表格', !!document.querySelector('#noteEditorMount table td'));
    // ---------- 表格网格编辑 ----------
    const firstCell = document.querySelector('#noteEditorMount .note-live-block table td');
    firstCell.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    check('点击表格单元格进入网格编辑', !!notesWorkspace.editor.tableEdit && firstCell.isContentEditable);
    firstCell.textContent = 'Attention 改';
    firstCell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
    await sleep(60);
    check('表格 Tab 移到下一单元格并回写源码', notesWorkspace.editor.textarea.value.includes('Attention 改') && notesWorkspace.editor.tableEdit?.col === 1);
    const linesBeforeEnter = notesWorkspace.editor.textarea.value.split('\n').length;
    notesWorkspace.editor.tableEdit.cell.textContent = '作用改';
    notesWorkspace.editor.tableEdit.cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    await sleep(60);
    check('表格 Enter 到下一行并在末尾追加新行', notesWorkspace.editor.textarea.value.includes('作用改') && notesWorkspace.editor.textarea.value.split('\n').length === linesBeforeEnter + 1 && !!notesWorkspace.editor.tableEdit);
    notesWorkspace.editor.tableEdit.cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(60);
    check('表格 Escape 提交退出网格编辑', !notesWorkspace.editor.tableEdit);
    // ---------- 表格工具条行列操作 ----------
    const cell2 = document.querySelector('#noteEditorMount .note-live-block table td');
    cell2.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    check('表格编辑显示行列工具条', !!document.querySelector('.note-table-tools'));
    document.querySelector('.note-table-tools [data-act="row-down"]').click();
    await sleep(60);
    check('工具条下方插入行', notesWorkspace.editor.textarea.value.split('\n').length === linesBeforeEnter + 2 && !!notesWorkspace.editor.tableEdit);
    document.querySelector('.note-table-tools [data-act="col-del"]').click();
    await sleep(60);
    check('工具条删除此列', !notesWorkspace.editor.textarea.value.includes('模块') && notesWorkspace.editor.textarea.value.includes('作用改'));
    notesWorkspace.editor.tableEdit.cell.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(60);
    check('分块 Live Preview 共享脚注定义与引用', !!document.querySelector('#noteEditorMount .md-footnote-ref') && document.querySelector('#noteEditorMount .md-footnotes')?.textContent.includes('需要回到原文核对'));
    const mermaidBlock = document.querySelector('#noteEditorMount .md-mermaid');
    check('Mermaid 离开源码块后生成 SVG', mermaidBlock?.dataset.mermaidState === 'done' && !!mermaidBlock.querySelector('svg'), mermaidBlock?.textContent.slice(0, 160));
    const mermaidLabels = [...mermaidBlock.querySelectorAll('text, .nodeLabel')].filter(element => element.textContent.trim());
    check('Mermaid 节点文字保留且具有可见尺寸', mermaidLabels.some(element => element.textContent.includes('证据')) && mermaidLabels.every(element => element.getBoundingClientRect().width > 0 && element.getBoundingClientRect().height > 0), mermaidLabels.map(element => element.textContent).join('|'));
    mermaidBlock.closest('.note-live-block').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    check('复杂图表块在当前块内编辑完整源码', notesWorkspace.editor.active?.complex && notesWorkspace.editor.active.input.value.includes('flowchart LR'));
    notesWorkspace.editor.active.input.value = notesWorkspace.editor.active.input.value.replace('B[笔记]', 'B[知识]');
    notesWorkspace.editor.active.input.dispatchEvent(new Event('input', { bubbles: true }));
    check('复杂块输入时不被重渲染打断', notesWorkspace.editor.active?.input.value.includes('B[知识]'));
    notesWorkspace.editor.active.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(40);
    notesWorkspace.editor.active.input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await sleep(500);
    check('离开复杂块后更新对应 SVG', document.querySelector('#noteEditorMount .md-mermaid svg')?.textContent.includes('知识'));
    check('安全 HTML 组件保留且脚本与事件被清除', !!document.querySelector('#noteEditorMount details summary') && !document.querySelector('#noteEditorMount script') && !document.querySelector('#noteEditorMount img[onerror]'));
    const safeHtmlSpan = [...document.querySelectorAll('#noteEditorMount details span')].find(element => element.textContent === '安全 HTML');
    check('HTML 保留安全样式但拒绝定位与 URL 注入', safeHtmlSpan?.style.color === 'red' && !safeHtmlSpan.style.position && !safeHtmlSpan.style.backgroundImage);
    await editNoteLine(0);
    const taskCheckbox = document.querySelector('#noteEditorMount input[data-task-line]');
    taskCheckbox.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await sleep(80);
    check('编辑其他行时仍可勾选任务并更新 Markdown', notesWorkspace.editor.textarea.value.includes('- [ ] 对照原始论文证据'));
    await notesWorkspace.flush();
    await notesWorkspace.linkPaper(attention.id);
    await sleep(300);
    check('本地联想显示关联原因与相关笔记', document.querySelector('#noteContextPanel').textContent.includes('关联同一论文') && document.querySelector('#noteContextPanel').textContent.includes('相关笔记'));
    await editNoteLine(0);
    document.querySelector('#noteEditorMount [data-paper-id]').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
    await sleep(450);
    check('编辑其他行时点击论文链接仍完成跳转', state.view === 'reader' && state.readerPaperId === attention.id);
    showView('notes');
    await sleep(120);
    await notesWorkspace.openNote(globalNoteId);
    await sleep(500);
    await takeReadmeShot('09-notes');

    // ---------- 8. 元数据编辑 ----------
    await bridge.updatePaper(attention.id, { tags: ['transformer', 'NLP'] });
    const re2 = await bridge.getPaper(attention.id);
    check('标签保存', (re2.tags || []).includes('transformer'));

    // ---------- 9. 3D 图谱 ----------
    showView('graph');
    await sleep(1200);
    const graph = window.__pg.graph;
    await takeReadmeShot('04-graph');
    check('3D 图谱构建', graph && graph.nodes.length === 6, 'nodes=' + (graph && graph.nodes.length));
    check('图谱边数量与链接一致', graph && graph.edges.length === state.links.length, `edges=${graph && graph.edges.length} links=${state.links.length}`);
    const legend = document.querySelector('#graphLegend');
    check('图例底部提示固定为三行', document.querySelectorAll('#graphLegend .legend-tip > span').length === 3
      && [...document.querySelectorAll('#graphLegend .legend-tip > span')].every(line => getComputedStyle(line).display === 'block'));
    check('图例使用窄栏且默认半透明', legend.getBoundingClientRect().width <= 190 && parseFloat(getComputedStyle(legend).opacity) < 1,
      `width=${legend.getBoundingClientRect().width} opacity=${getComputedStyle(legend).opacity}`);
    legend.focus();
    await sleep(250);
    check('图例 hover／focus 后恢复实心', parseFloat(getComputedStyle(legend).opacity) === 1, getComputedStyle(legend).opacity);
    legend.blur();

    const graphSearchInput = document.querySelector('#searchInput');
    graphSearchInput.value = 'transformer';
    graphSearchInput.dispatchEvent(new Event('input'));
    await sleep(150);
    check('图谱搜索高亮全部匹配节点', graph.searchMatchedIds.size >= 2 && graph.nodes.filter(n => graph.searchMatchedIds.has(n.id)).every(n => n.mesh.material.color.getHex() === 0xffd54a && n.mesh.material.opacity === 1), 'matches=' + graph.searchMatchedIds.size);
    check('图谱搜索弱化未匹配节点', graph.nodes.filter(n => !graph.searchMatchedIds.has(n.id)).every(n => n.mesh.material.opacity < 1));
    graphSearchInput.value = '';
    graphSearchInput.dispatchEvent(new Event('input'));
    await sleep(100);
    check('清空图谱搜索恢复节点', graph.searchMatchedIds.size === 0 && graph.nodes.every(n => n.mesh.material.opacity === 1));

    // ---------- 9.0 网络 / 时间线布局切换 ----------
    const timelineBtn = document.querySelector('[data-graph-mode="timeline"]');
    const networkBtn = document.querySelector('[data-graph-mode="network"]');
    check('图谱布局切换按钮存在', !!timelineBtn && !!networkBtn);
    if (timelineBtn && networkBtn) {
      graph.select(attention.id);
      timelineBtn.click();
      await sleep(350);
      check('时间线模式已激活', graph.viewMode === 'timeline' && timelineBtn.getAttribute('aria-pressed') === 'true');
      check('时间线节点共面且按年份升序', graph.nodes.every(n => Math.abs(n.pos.z) < 1e-6) && graph.timelineColumns.every((c, i, a) => i === 0 || (a[i - 1].year !== null && (c.year === null || a[i - 1].year <= c.year))));
      check('同年节点纵向避让', graph.nodes.every((a, i) => graph.nodes.every((b, j) => i === j || String(a.paper.year) !== String(b.paper.year) || Math.abs(a.pos.y - b.pos.y) >= 18)));
      const yearRuler = document.querySelector('#graphTimelineRuler');
      check('年份参考线与固定字号标尺已创建', graph.timelineColumns.length > 0 && graph.timelineGroup.children.length === graph.timelineColumns.length && yearRuler && yearRuler.children.length === graph.timelineColumns.length && getComputedStyle(yearRuler.children[0]).fontSize === '14px');
      const rulerCameraX = graph.camera.position.x, rulerTargetX = graph.controls.target.x;
      graph.camera.position.x += 23;
      graph.controls.target.x += 23;
      graph.controls.update();
      graph._positionTimelineRuler();
      const rulerCanvasRect = graph.renderer.domElement.getBoundingClientRect();
      const rulerBounds = yearRuler.getBoundingClientRect();
      const rulerErrors = graph.timelineColumns.map((column, index) => {
        const point = graph.camera.position.clone().set(column.x * graph.timelineScale.x, graph.timelineLabelY * graph.timelineScale.y, 0).project(graph.camera);
        const expected = (point.x * 0.5 + 0.5) * rulerCanvasRect.width + rulerCanvasRect.left - rulerBounds.left;
        return Math.abs(parseFloat(yearRuler.children[index].style.left) - expected);
      });
      check('时间线平移后刻度与参考线保持对齐', rulerErrors.every(error => error < 0.05), 'maxErr=' + Math.max(...rulerErrors).toFixed(4));
      graph.camera.position.x = rulerCameraX;
      graph.controls.target.x = rulerTargetX;
      graph.controls.update();
      graph._positionTimelineRuler();
      check('时间线禁止三维旋转', graph.controls.enableRotate === false);
      check('时间线操作提示使用二维平移', document.querySelector('#graphLegend .legend-tip').textContent.includes('拖动平移'));
      check('切换布局保留选中状态', graph.selectedIds.includes(attention.id));
      graph.select(bert.id, true);
      check('时间线 Shift 加选显示两篇之间全部路径', graph.selectedIds.length === 2 && graph.pathInfo && graph.pathInfo.mode === 'all' && graph.pathInfo.edgeCount > 0, JSON.stringify(graph.pathInfo));
      graph.select(attention.id);
      const timelineControls = document.querySelector('#graphTimelineCtl');
      const yearSelect = document.querySelector('#graphYearSelect');
      check('时间线导航与缩放控件存在', !!timelineControls && !!yearSelect);
      if (timelineControls && yearSelect) {
        check('时间线工具条显示且年份选项完整', !timelineControls.classList.contains('hidden') && yearSelect.options.length === graph.timelineColumns.length, 'options=' + yearSelect.options.length);
        const lastIndex = graph.timelineColumns.length - 1;
        yearSelect.value = graph.timelineColumns[lastIndex].key;
        yearSelect.dispatchEvent(new Event('change'));
        await waitFor(() => !graph._camAnim, 10000);
      await sleep(50);
        check('年份下拉跳转定位相机', graph.activeTimelineKey === graph.timelineColumns[lastIndex].key && Math.abs(graph.controls.target.x - graph.timelineColumns[lastIndex].x) < 0.01);
        document.querySelector('#graphPrevYear').click();
        await waitFor(() => !graph._camAnim, 10000);
      await sleep(50);
        check('上一年按钮跳转', graph.activeTimelineKey === graph.timelineColumns[lastIndex - 1].key);
        document.querySelector('#graphNextYear').click();
        await waitFor(() => !graph._camAnim, 10000);
      await sleep(50);
        check('下一年按钮返回', graph.activeTimelineKey === graph.timelineColumns[lastIndex].key);
        const distanceBeforeZoom = graph.camera.position.distanceTo(graph.controls.target);
        document.querySelector('#graphZoomIn').click();
        await sleep(350);
        const distanceAfterZoomIn = graph.camera.position.distanceTo(graph.controls.target);
        check('时间线放大缩短相机距离', distanceAfterZoomIn < distanceBeforeZoom, `${distanceBeforeZoom.toFixed(1)}→${distanceAfterZoomIn.toFixed(1)}`);
        document.querySelector('#graphZoomOut').click();
        await sleep(350);
        check('时间线缩小恢复相机距离', Math.abs(graph.camera.position.distanceTo(graph.controls.target) - distanceBeforeZoom) < 0.1);
        document.querySelector('#graphZoomFit').click();
        await waitFor(() => !graph._camAnim, 10000);
      await sleep(50);
        check('适配全图保持当前年份', graph.activeTimelineKey === graph.timelineColumns[lastIndex].key);
      }
      const graphCanvas = graph.renderer.domElement;
      const labelNode = graph.nodes[0];
      const labelPixels = () => {
        const distance = graph.camera.position.distanceTo(labelNode.label.position);
        return labelNode.label.scale.y * graphCanvas.clientHeight / (2 * distance * Math.tan(graph.camera.fov * Math.PI / 360));
      };
      const normalLabelSize = labelPixels();
      check('时间线节点标签为 24px', Math.abs(normalLabelSize - 24) < 0.2, normalLabelSize.toFixed(2));
      const visibleLabelRects = () => graph.nodes.filter(n => n.label.visible).map(n => {
        const p = n.label.position.clone().project(graph.camera);
        return { x: (p.x * 0.5 + 0.5) * graphCanvas.clientWidth, y: (-p.y * 0.5 + 0.5) * graphCanvas.clientHeight, w: 24 * n.label.userData.aspect + 4, h: 28 };
      });
      const labelRects = visibleLabelRects();
      let labelOverlaps = 0;
      for (let i = 0; i < labelRects.length; i++) for (let j = i + 1; j < labelRects.length; j++) {
        const a = labelRects[i], b = labelRects[j];
        if (Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.y - b.y) < (a.h + b.h) / 2) labelOverlaps++;
      }
      check('放大节点标签无重叠', labelOverlaps === 0, 'overlaps=' + labelOverlaps);
      const hiddenLabel = graph.nodes.find(n => !n.label.visible);
      if (hiddenLabel) {
        graph.hoverId = hiddenLabel.id;
        await sleep(120);
        check('悬停优先显示被隐藏标签', hiddenLabel.label.visible);
        graph.hoverId = null;
      }
      const normalDistance = graph.camera.position.distanceTo(graph.controls.target);
      graphCanvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true }));
      await sleep(500);
      check('普通滚轮执行整体缩放', Math.abs(graph.camera.position.distanceTo(graph.controls.target) - normalDistance) > 0.1);
      check('普通滚轮论文标签字号不变', Math.abs(labelPixels() - normalLabelSize) < 0.2, `${normalLabelSize.toFixed(2)}→${labelPixels().toFixed(2)}`);
      const axisNode = graph.nodes.find(n => Math.abs(n.pos.x) > 1);
      const axisGuide = graph.timelineGroup.children[0];
      const beforeAxisX = Math.abs(axisNode.pos.x);
      const beforeAxisY = axisGuide.geometry.attributes.position.getY(1);
      const beforeAxisDistance = graph.camera.position.distanceTo(graph.controls.target);
      const beforeAxisLabelSize = labelPixels();
      graphCanvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, shiftKey: true, bubbles: true, cancelable: true }));
      await sleep(300);
      check('Shift 滚轮只横向缩放', Math.abs(axisNode.pos.x) > beforeAxisX && Math.abs(axisGuide.geometry.attributes.position.getY(1) - beforeAxisY) < 1e-6 && Math.abs(graph.camera.position.distanceTo(graph.controls.target) - beforeAxisDistance) < 0.01);
      check('横向缩放论文标签字号不变', Math.abs(labelPixels() - beforeAxisLabelSize) < 0.2);
      const beforeCtrlX = axisNode.pos.x;
      graphCanvas.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, ctrlKey: true, bubbles: true, cancelable: true }));
      await sleep(300);
      check('Ctrl 滚轮只纵向缩放', axisGuide.geometry.attributes.position.getY(1) > beforeAxisY && Math.abs(axisNode.pos.x - beforeCtrlX) < 1e-6 && Math.abs(graph.camera.position.distanceTo(graph.controls.target) - beforeAxisDistance) < 0.01);
      check('纵向缩放论文标签字号不变', Math.abs(labelPixels() - beforeAxisLabelSize) < 0.2);
      graph.fitView();
      await waitFor(() => !graph._camAnim, 10000);
      await sleep(50);
      const lineageBtn = document.querySelector('#graphSideLineage');
      check('单篇论文发展史入口存在', !!lineageBtn);
      if (lineageBtn) {
        graph.opts.onSelect(attention.id, [attention.id]);
        await sleep(60);
        const rulerBounds = document.querySelector('#graphTimelineRuler').getBoundingClientRect();
        const sideBounds = document.querySelector('#graphSide').getBoundingClientRect();
        check('年份标尺避让论文详情栏', rulerBounds.right <= sideBounds.left - 10, `rulerRight=${rulerBounds.right} sideLeft=${sideBounds.left}`);
        graph.fitView();
        await waitFor(() => !graph._camAnim, 10000);
      await sleep(50);
        const maxNodeScreenX = Math.max(...graph.nodes.map(n => (n.pos.clone().project(graph.camera).x * 0.5 + 0.5) * graph.renderer.domElement.clientWidth));
        check('时间线节点适配时避让详情栏', maxNodeScreenX <= sideBounds.left - 8, `nodeRight=${maxNodeScreenX.toFixed(1)} sideLeft=${sideBounds.left}`);
        lineageBtn.click();
        await sleep(500);
        const expectedIds = new Set([attention.id]);
        for (const direction of ['upstream', 'downstream']) {
          const queue = [attention.id];
          while (queue.length) {
            const current = queue.shift();
            for (const link of state.links) {
              const matches = direction === 'upstream' ? link.from === current : link.to === current;
              const next = direction === 'upstream' ? link.to : link.from;
              if (matches && !expectedIds.has(next)) { expectedIds.add(next); queue.push(next); }
            }
          }
        }
        check('发展史仅保留完整上下游节点', graph.viewMode === 'timeline' && graph.nodes.length === expectedIds.size && graph.nodes.every(n => expectedIds.has(n.id)), `nodes=${graph.nodes.length} expected=${expectedIds.size}`);
        check('发展史保留中心论文选中', state.graphLineageId === attention.id && graph.selectedIds.includes(attention.id));
        const lineageBar = document.querySelector('#graphLineageBar');
        check('发展史标题与上下游计数可见', lineageBar && !lineageBar.classList.contains('hidden') && lineageBar.textContent.includes('上游') && lineageBar.textContent.includes('下游'));
        await takeReadmeShot('04-graph-lineage');
        document.querySelector('#graphLineageClear').click();
        await sleep(500);
        check('退出发展史恢复完整图谱', state.graphLineageId === null && graph.nodes.length === state.papers.length && lineageBar.classList.contains('hidden'));
      }
      await takeReadmeShot('04-graph-timeline');
      networkBtn.click();
      await sleep(800);
      check('切回网络模式并恢复三维布局', graph.viewMode === 'network' && graph.controls.enableRotate === true && graph.timelineGroup.children.length === 0 && graph.nodes.some(n => Math.abs(n.pos.z) > 0.01));
      check('切回网络仍保留选中状态', graph.selectedIds.includes(attention.id));
      const centroid = graph.nodes.reduce((sum, node) => sum.add(node.pos), graph.camera.position.clone().set(0, 0, 0)).multiplyScalar(1 / graph.nodes.length);
      check('图谱旋转目标位于全部节点质心', graph.controls.target.distanceTo(centroid) < 0.01, graph.controls.target.toArray().map(v => v.toFixed(2)).join(','));
      const graphBounds = graph.renderer.domElement.getBoundingClientRect();
      graph.camera.updateMatrixWorld();
      const graphPoints = graph.nodes.flatMap(n => [n.pos, n.label.position]).map(point => point.clone().project(graph.camera));
      check('图谱适配后节点与标签不被边界截断', graphPoints.every(point => point.z >= -1 && point.z <= 1 && point.x >= -1 && point.x <= 1 && point.y >= -1 && point.y <= 1), 'points=' + graphPoints.length);
      graph.controls.target.copy(attention.id ? graph.nodes[0].pos : centroid);
      graph._centerNetworkRotation();
      check('拖动旋转前重新对齐节点质心', graph.controls.target.distanceTo(centroid) < 0.01);
      graph.select(null);
    }

    // 选中 Attention（默认 2 跳）：BERT/ViT/S2S/GPT 均 1 跳蓝色；ResNet 2 跳橙色
    const s2s = state.papers.find(p => /Sequence to Sequence/i.test(p.title || ''));
    const resnet = state.papers.find(p => /ResNet|Residual/i.test(p.title || ''));
    graph.select(attention.id);
    const nodeColor = (pid) => {
      const nd = graph.nodes.find(n => n.id === pid);
      return nd ? nd.mesh.material.color.getHex() : null;
    };
    check('选中节点为黄色', nodeColor(attention.id) === 0xffd54a, nodeColor(attention.id) && nodeColor(attention.id).toString(16));
    check('1 跳论文(BERT/ViT/S2S)显示蓝色', [bert.id, vit.id, s2s.id].every(id => nodeColor(id) === 0x4aa3ff),
      [bert.id, vit.id, s2s.id].map(id => nodeColor(id) && nodeColor(id).toString(16)).join(','));
    check('2 跳论文(ResNet)显示橙色', nodeColor(resnet.id) === 0xff7a4a, nodeColor(resnet.id) && nodeColor(resnet.id).toString(16));
    check('跳数滑条默认 2', graph.hopDepth === 2);
    // 模拟真实点击选择后的回调（onSelect 驱动滑条显隐）
    graph.opts.onSelect(attention.id, graph.selectedIds);
    check('选中后跳数滑条显示', !document.querySelector('#graphHopCtl').classList.contains('hidden'));

    // 图谱内显示当前节点的并行抓取／下载进度，切换节点时严格隔离。
    check('图谱侧栏包含引用进度区', !!document.querySelector('#graphSideProgress'));
    if (window.__pg.receiveRefsProgress) {
      window.__pg.receiveRefsProgress({ paperId: attention.id, stage: 'download', current: 2, total: 5, active: 2, pending: 3, concurrency: 3, currentItem: 'Parallel reference', note: '下载中…' });
      const gp = document.querySelector('#graphSideProgress');
      check('图谱显示并行进度与并发数', gp && !gp.classList.contains('hidden') && gp.textContent.includes('2 / 5') && gp.textContent.includes('并发 3'), gp && gp.textContent);
      showView('library');
      await sleep(4200);
      showView('graph');
      await sleep(350);
      graph.opts.onSelect(attention.id, [attention.id]);
      check('运行中的下载进度超过 4 秒且往返图谱后仍恢复', !gp.classList.contains('hidden') && gp.textContent.includes('2 / 5'), gp.textContent);
      graph.opts.onSelect(bert.id, [bert.id]);
      check('切换节点不显示上一论文进度', gp && gp.classList.contains('hidden'), gp && gp.textContent);
      window.__pg.receiveRefsProgress({ paperId: bert.id, stage: 'references', current: 1, total: 4, currentItem: 'BERT reference', note: '解析中' });
      check('新节点显示自己的抓取进度', gp && !gp.classList.contains('hidden') && gp.textContent.includes('1 / 4') && gp.textContent.includes('BERT reference'), gp && gp.textContent);
    } else {
      check('图谱进度事件入口已暴露', false);
    }
    graph.opts.onSelect(attention.id, [attention.id]);
    await takeReadmeShot('05-graph-selected');

    // ---------- 9.1 流光方向 + 详情栏引用列表 + BibTeX ----------
    check('每条边都有流光点（被引→引用方）', graph.edges.length > 0 && graph.edges.every(e => e.pulse && e.pulse.isSprite));
    // 采样两次位置：应严格沿线段、且沿 b（被引）→ a（引用方）推进
    const flowBefore = graph.edges.map(e => e.pulse.position.clone());
    await sleep(400);
    check('流光沿连线从被引流向引用方', graph.edges.every((e, i) => {
      const a = e.a.pos, b = e.b.pos, ab = a.clone().sub(b), len2 = ab.lengthSq();
      if (len2 < 1e-6) return true;
      const tOf = (p) => Math.max(0, Math.min(1, p.clone().sub(b).dot(ab) / len2));
      const t0 = tOf(flowBefore[i]), t1 = tOf(e.pulse.position);
      let dt = t1 - t0; if (dt < -0.5) dt += 1; // 回绕修正
      const onLine = e.pulse.position.distanceTo(b.clone().add(ab.clone().multiplyScalar(t1))) < 0.8;
      return onLine && dt > 0;
    }));
    const bib = window.__pg.bibtexOf(attention);
    check('BibTeX 生成格式正确', /^@(article|misc)\{[^\s,]+,\n/.test(bib) && bib.includes('Attention Is All You Need') && bib.includes('Vaswani'), bib.split('\n')[0]);
    const refsN = refsOf(attention.id).length, citesN0 = citesOf(attention.id).length;
    check('详情栏条目数与引用数据一致',
      document.querySelectorAll('#graphSideRefs .gs-item').length === refsN &&
      document.querySelectorAll('#graphSideCites .gs-item').length === citesN0,
      `refs=${refsN} cites=${citesN0}`);
    check('单条 BibTeX 复制按钮齐全', document.querySelectorAll('#graphSide .gs-bib').length === refsN + citesN0);
    check('分区批量复制按钮齐全', document.querySelectorAll('#graphSide .gs-bib-all').length === (refsN ? 1 : 0) + (citesN0 ? 1 : 0));
    check('条目含标题与作者', !!document.querySelector('#graphSide .gs-item-title') && !!document.querySelector('#graphSide .gs-item-sub'));
    const graphRefSearch = document.querySelector('#graphSideCites .gs-ref-controls input');
    graphRefSearch.value = 'BERT';
    graphRefSearch.dispatchEvent(new Event('input'));
    check('图谱引用面板搜索过滤', document.querySelectorAll('#graphSideCites .gs-item').length === 1 && document.querySelector('#graphSideCites').textContent.includes('BERT'));
    const graphRefSort = document.querySelector('#graphSideCites .gs-ref-controls select');
    graphRefSort.value = 'title';
    graphRefSort.dispatchEvent(new Event('change'));
    const graphRefTitles = [...document.querySelectorAll('#graphSideCites .gs-item-title')].map(el => el.textContent);
    check('图谱引用面板排序与搜索状态保留', state.refSort === 'title' && graphRefTitles.every((title, i) => i === 0 || graphRefTitles[i - 1].localeCompare(title, 'zh', { sensitivity: 'base' }) <= 0) && document.querySelector('#graphSideCites .gs-ref-controls input').value === 'BERT', graphRefTitles.join(' | '));
    const graphRefSearchReset = document.querySelector('#graphSideCites .gs-ref-controls input');
    graphRefSearchReset.value = '';
    graphRefSearchReset.dispatchEvent(new Event('input'));
    const graphRefSortReset = document.querySelector('#graphSideCites .gs-ref-controls select');
    graphRefSortReset.value = 'year';
    graphRefSortReset.dispatchEvent(new Event('change'));
    // 跳数滑条调到 1：2 跳的 ResNet 应变灰
    const hopRange = document.querySelector('#hopRange');
    hopRange.value = '1';
    hopRange.dispatchEvent(new Event('input'));
    check('1 跳档位下 ResNet 变灰', nodeColor(resnet.id) === 0x5b6270, nodeColor(resnet.id) && nodeColor(resnet.id).toString(16));
    hopRange.value = '2';
    hopRange.dispatchEvent(new Event('input'));
    check('回到 2 跳档位 ResNet 恢复橙色', nodeColor(resnet.id) === 0xff7a4a);
    // 反向验证：选中 ViT 时 Attention 为 1 跳蓝色
    graph.select(vit.id);
    check('反向验证：Attention 对 ViT 显示蓝色', nodeColor(attention.id) === 0x4aa3ff, nodeColor(attention.id) && nodeColor(attention.id).toString(16));

    // ---------- 9.6 Shift 多选与最短关联轮廓 ----------
    graph.select(attention.id);
    graph.select(bert.id, true);
    check('Shift 多选两篇', graph.selectedIds.length === 2);
    const pathCount2 = graph.pathGroup.children.length;
    check('双选最短关联轮廓高亮', pathCount2 > 0, 'pathObjs=' + pathCount2);
    check('多选后选中节点均黄色', nodeColor(bert.id) === 0xffd54a && nodeColor(attention.id) === 0xffd54a);
    check('轮廓高亮不覆盖跳数颜色（ViT/S2S 仍蓝）', nodeColor(vit.id) === 0x4aa3ff && nodeColor(s2s.id) === 0x4aa3ff);
    graph.select(vit.id, true);
    check('Shift 多选三篇', graph.selectedIds.length === 3);
    check('三选后路径轮廓增加', graph.pathGroup.children.length > pathCount2, 'pathObjs=' + graph.pathGroup.children.length);
    // 多选跳数按最近选中节点计算：S2S 距 Attention 1 跳（距 BERT 2 跳）→ 取 1 跳蓝色
    check('多选跳数取最近距离（S2S 仍 1 跳蓝）', nodeColor(s2s.id) === 0x4aa3ff);
    graph.select(null);
    check('取消选择后全部变灰', [attention.id, bert.id, vit.id, s2s.id].every(id => nodeColor(id) === 0x5b6270));

    // ---------- 9.5 图谱标签常显 / 主题联动 / 来源导航 ----------
    check('所有节点标签常显', graph.labelGroup.children.length === state.papers.length, 'labels=' + graph.labelGroup.children.length);
    graph.setTheme('light');
    check('图谱主题切换为浅色', graph.T.edgeBase === 0xb9c2d2);
    graph.setTheme('dark');
    check('图谱主题切回深色', graph.T.other === 0x5b6270);
    // 从论文库进入 → 返回论文库
    state.graphFrom = 'library';
    document.querySelector('#btnGraphBack').click();
    await sleep(250);
    check('图谱退出回到论文库', state.view === 'library');
    // 从阅读器进入 → 返回该论文阅读页
    await openReader(attention.id);
    await sleep(700);
    document.querySelector('#btnGraphFromReader').click();
    await sleep(500);
    check('阅读器进入图谱', state.view === 'graph');
    check('返回按钮指向阅读器', document.querySelector('#btnGraphBack').textContent.includes('继续阅读'), document.querySelector('#btnGraphBack').textContent);
    window.__pg.receiveRefsProgress({ paperId: attention.id, status: 'start', stage: 'download', current: 1, total: 3, active: 1, pending: 2, concurrency: 2, currentItem: 'Return to reader', note: '下载中…' });
    document.querySelector('#btnGraphBack').click();
    await sleep(300);
    check('图谱退出回到阅读器', state.view === 'reader' && state.readerPaperId === attention.id);
    showView('graph');
    await sleep(4200);
    document.querySelector('#btnGraphBack').click();
    await sleep(250);
    check('图谱返回阅读器后下载进度条仍存在', !document.querySelector('#refsProgress').classList.contains('hidden') && document.querySelector('#refsProgress').textContent.includes('1 / 3'), document.querySelector('#refsProgress').textContent);
    window.__pg.refsProgressUI.end(attention.id);

    // ---------- 10. 手动关联 + 解除 ----------
    await bridge.addLink(resnet.id, attention.id, 'manual');
    await refreshData();
    check('手动添加引用关联', refsOf(resnet.id).some(x => x.paper.id === attention.id));
    const lk = state.links.find(l => l.from === resnet.id && l.to === attention.id);
    await bridge.removeLink(lk.id);
    await refreshData();
    check('移除引用关联', !refsOf(resnet.id).some(x => x.paper.id === attention.id));

    // ---------- 10.1 详情栏「展开全部」交互 ----------
    // 补足 ≥4 条被引，覆盖展开/收起；结束后清理临时关联
    const tmpLinkIds = [];
    for (const p of state.papers) {
      if (citesOf(attention.id).length >= 4) break;
      if (p.id === attention.id || citesOf(attention.id).some(x => x.paper.id === p.id)) continue;
      const l = await bridge.addLink(p.id, attention.id, 'manual');
      if (l && l.id) tmpLinkIds.push(l.id);
      await refreshData();
    }
    const citesN1 = citesOf(attention.id).length;
    check('测试数据补足 ≥4 条被引', citesN1 >= 4, 'cites=' + citesN1);
    graph.opts.onSelect(attention.id, [attention.id]);
    check('默认仅显示前 3 条', document.querySelectorAll('#graphSideCites .gs-item').length === 3);
    const expandBtn = document.querySelector('#graphSideCites .gs-expand');
    check('超过 3 条出现展开按钮', !!expandBtn && expandBtn.textContent.includes(String(citesN1)));
    expandBtn.click();
    check('展开显示全部论文', document.querySelectorAll('#graphSideCites .gs-item').length === citesN1);
    document.querySelector('#graphSideCites .gs-expand').click();
    check('收起后回到前 3 条', document.querySelectorAll('#graphSideCites .gs-item').length === 3);
    for (const id of tmpLinkIds) await bridge.removeLink(id);
    await refreshData();

    // ---------- 10.2 详情栏作者名单折叠（超 3 行省略中间） ----------
    showView('graph');
    await sleep(300);
    const origAuthors = (state.papers.find(p => p.id === attention.id) || {}).authors || [];
    await bridge.updatePaper(attention.id, { authors: Array.from({ length: 30 }, (_, i) => `Test Author ${i + 1}`) });
    await refreshData();
    graph.opts.onSelect(attention.id, [attention.id]);
    await sleep(50);
    const authEl = document.querySelector('#graphSideAuthors');
    const authToggle = authEl && authEl.querySelector('.gs-auth-toggle');
    check('作者超 3 行时折叠并出现展开按钮', !!authToggle && !!authEl.querySelector('.gs-auth-omit'), authEl && authEl.textContent.slice(0, 60));
    check('折叠态保留首行与末位作者', !!authEl && authEl.textContent.includes('Test Author 1') && authEl.textContent.includes('Test Author 30'));
    check('折叠态省略中间作者', !!authEl && !authEl.textContent.includes('Test Author 15'));
    if (authToggle) authToggle.click();
    check('点击展开显示全部作者', authEl.textContent.includes('Test Author 15') && authEl.textContent.includes('收起'));
    const collapseBtn = authEl.querySelector('.gs-auth-toggle');
    if (collapseBtn) collapseBtn.click(); // 复位展开状态
    await bridge.updatePaper(attention.id, { authors: origAuthors });
    await refreshData();
    graph.opts.onSelect(attention.id, [attention.id]);
    check('作者恢复后不再折叠', !document.querySelector('#graphSideAuthors .gs-auth-omit'));

    // ---------- 10.3 库内相似度（文献耦合 × 同被引） ----------
    const simEdges = window.__pg.sim.computeSimEdges(state.papers, state.links);
    check('相似边计算返回数组', Array.isArray(simEdges), 'n=' + (simEdges && simEdges.length));
    const bvPair = simEdges.find(e => (e.a === bert.id && e.b === vit.id) || (e.a === vit.id && e.b === bert.id));
    check('BERT↔ViT 共同引用 Attention 产生相似边', !!bvPair && bvPair.score > 0, bvPair && ('score=' + bvPair.score.toFixed(3)));
    check('相似分数在 (0,1] 且整体降序', simEdges.every((e, i) => e.score > 0 && e.score <= 1 && (i === 0 || simEdges[i - 1].score >= e.score)));
    graph.opts.onSelect(bert.id, [bert.id]);
    await sleep(50);
    const simItems = document.querySelectorAll('#graphSideSim .gs-item');
    check('详情栏显示相似论文区', simItems.length > 0, 'n=' + simItems.length);
    check('相似论文含相似度角标', !!document.querySelector('#graphSideSim .gs-sim-score'));
    if (simItems.length) simItems[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    await sleep(80);
    check('点击相似论文跳转选中', !!state.graphSelectedId && state.graphSelectedId !== bert.id, 'selected=' + state.graphSelectedId);
    graph.opts.onSelect(attention.id, [attention.id]);

    // ---------- 10.4 库外发现（经典先驱 / 衍生新作） ----------
    // 构造重叠的未入库条目：BERT 与 ViT 共同引用同一篇先驱，同一篇综述同时引用二者
    const extPrior = { key: 'test:prior-1', dir: 'out', title: 'Shared Foundation Work', authors: ['F. One'], year: '2001', doi: '10.1/prior1', citeCount: 500, source: 'test', fetchedAt: Date.now() };
    const extDeriv = { key: 'test:deriv-1', dir: 'in', title: 'Survey Citing Many', authors: ['S. Two'], year: '2024', doi: '10.1/deriv1', citeCount: 30, source: 'test', fetchedAt: Date.now() };
    const bertExt = ((await bridge.getPaper(bert.id)).externalRefs) || [];
    const vitExt = ((await bridge.getPaper(vit.id)).externalRefs) || [];
    await bridge.updatePaper(bert.id, { externalRefs: [...bertExt, extPrior, extDeriv] });
    await bridge.updatePaper(vit.id, { externalRefs: [...vitExt, extPrior, extDeriv] });
    await refreshData();
    const agg = window.__pg.sim.aggregateExternal(state.papers, null);
    const priorRec = agg.prior.find(r => /Shared Foundation Work/.test(r.entry.title || ''));
    const derivRec = agg.derivative.find(r => /Survey Citing Many/.test(r.entry.title || ''));
    check('先驱聚合：共同参考文献计数 2', !!priorRec && priorRec.count === 2, priorRec && ('count=' + priorRec.count));
    check('衍生聚合：共同被引计数 2', !!derivRec && derivRec.count === 2, derivRec && ('count=' + derivRec.count));
    showView('library');
    await sleep(200);
    document.querySelector('#btnDiscover').click();
    await sleep(80);
    check('发现弹窗打开', !document.querySelector('#discoverModal').classList.contains('hidden'));
    const priorItems = document.querySelectorAll('#discPriorList .ref-item');
    const derivItems = document.querySelectorAll('#discDerivativeList .ref-item');
    check('先驱列表渲染条目与计数角标', priorItems.length >= 1 && document.querySelector('#discPriorList .disc-cnt').textContent.includes('2'), 'n=' + priorItems.length);
    check('衍生列表渲染条目', derivItems.length >= 1, 'n=' + derivItems.length);
    check('条目含下载入库按钮', !!document.querySelector('#discPriorList .ext-dl') && !!document.querySelector('#discDerivativeList .ext-dl'));
    await takeReadmeShot('08-discover');
    document.querySelector('#discoverClose').click();
    check('发现弹窗关闭', document.querySelector('#discoverModal').classList.contains('hidden'));
    await bridge.updatePaper(bert.id, { externalRefs: bertExt });
    await bridge.updatePaper(vit.id, { externalRefs: vitExt });
    await refreshData();

    // ---------- 11. 搜索 ----------
    state.search = 'bert';
    renderLibrary();
    check('库内搜索过滤且保留分区', document.querySelectorAll('#libraryGrid .card').length === 1 && document.querySelector('#libraryGrid .card').closest('.rating-section'));
    state.search = '';
    renderLibrary();
    check('论文库卡片提供带文字的删除按钮', document.querySelectorAll('#libraryGrid .card [data-act="del"]').length === state.papers.length
      && [...document.querySelectorAll('#libraryGrid .card [data-act="del"]')].every(button => button.textContent.trim() === '删除'));
    check('论文卡片移除阅读与引用按钮', !document.querySelector('#libraryGrid .card [data-act="open"]') && !document.querySelector('#libraryGrid .card [data-act="fetch"]'));
    const deleteButton = document.querySelector('#libraryGrid .card [data-act="del"]');
    document.documentElement.dataset.theme = 'light';
    check('论文删除按钮使用醒目警示红', getComputedStyle(deleteButton).color === 'rgb(217, 45, 32)', getComputedStyle(deleteButton).color);
    document.documentElement.dataset.theme = previousTheme;
    const previousNativeConfirm = window.confirm;
    window.confirm = () => false;
    deleteButton.click();
    await sleep(80);
    window.confirm = previousNativeConfirm;
    const appConfirm = document.querySelector('#confirmModal');
    check('论文删除使用应用内确认弹窗', !!appConfirm && !appConfirm.classList.contains('hidden'));
    if (appConfirm) {
      appConfirm.querySelector('#confirmCancel').click();
      await sleep(40);
      check('取消删除保留论文且关闭弹窗', appConfirm.classList.contains('hidden') && state.papers.length === 6);
    }

    // ---------- 11.1 批量管理 ----------
    document.querySelector('#btnBulkMode').click();
    await sleep(150);
    const bulkChecks = document.querySelectorAll('#libraryGrid .card .bulk-check').length;
    check('批量管理模式出现勾选框', state.bulkMode && bulkChecks === state.papers.length, 'checks=' + bulkChecks);
    document.querySelector('#libraryGrid .card .bulk-check').click();
    await sleep(150);
    check('批量勾选计数', document.querySelector('#bulkCount').textContent.includes('1'), document.querySelector('#bulkCount').textContent);
    document.querySelector('#bulkAll').click();
    await sleep(150);
    check('批量全选', state.bulkSelected.size === state.papers.length, 'selected=' + state.bulkSelected.size);
    document.querySelector('#bulkExit').click();
    await sleep(150);
    check('退出批量管理', !state.bulkMode && state.bulkSelected.size === 0);

    // ---------- 11.2 评星与星级分区 ----------
    check('卡片包含评星控件', document.querySelectorAll('#libraryGrid .card .stars').length === state.papers.length);
    const bertCard = [...document.querySelectorAll('#libraryGrid .card')].find(c => c.textContent.includes('BERT'));
    bertCard.querySelector('.star[data-star="5"]').click();
    await sleep(500);
    const b2 = await bridge.getPaper(bert.id);
    check('评星保存为 5 星', b2.rating === 5, 'rating=' + b2.rating);
    const sections = document.querySelectorAll('#libraryGrid .rating-section');
    check('星级分区渲染', sections.length >= 2, 'sections=' + sections.length);
    const sec5 = document.querySelector('#libraryGrid .rating-section[data-rating="5"]');
    check('5 星分区包含 BERT', !!sec5 && sec5.textContent.includes('BERT'));
    const sortSel = document.querySelector('#sortSelect');
    sortSel.value = 'title';
    sortSel.dispatchEvent(new Event('change'));
    await sleep(250);
    const firstCard = document.querySelector('#libraryGrid .card h3');
    check('按标题排序', !!firstCard && /An Image is Worth/i.test(firstCard.textContent), firstCard && firstCard.textContent);
    check('标题首字母分区且区内排序', document.querySelectorAll('#libraryGrid .rating-section').length >= 2 && document.querySelectorAll('#libraryGrid > .card').length === 0 && document.querySelector('#libraryGrid .rating-section').dataset.group === 'A');
    for (const mode of ['added', 'year', 'author', 'links']) {
      sortSel.value = mode;
      sortSel.dispatchEvent(new Event('change'));
      await sleep(120);
      check(`论文库 ${mode} 排序保持分区与区内排序`, document.querySelectorAll('#libraryGrid .rating-section').length > 0 && document.querySelectorAll('#libraryGrid > .card').length === 0 && [...document.querySelectorAll('#libraryGrid .card')].every(card => card.closest('.rating-section')), 'sections=' + document.querySelectorAll('#libraryGrid .rating-section').length);
    }
    sortSel.value = 'year';
    sortSel.dispatchEvent(new Event('change'));
    const yearHeads = [...document.querySelectorAll('#libraryGrid .rating-section')].map(section => section.dataset.group).filter(key => key !== 'unknown').map(Number);
    check('发表年份分区按新到旧排列', yearHeads.every((year, i) => i === 0 || yearHeads[i - 1] >= year), yearHeads.join(','));
    sortSel.value = 'rating';
    sortSel.dispatchEvent(new Event('change'));
    await sleep(250);

    // ---------- 11.3 图谱星级过滤（BERT 已 5 星） ----------
    state.graphFrom = 'library';
    showView('graph');
    await sleep(700);
    const gfilter = document.querySelector('#graphMinRating');
    gfilter.value = '5';
    gfilter.dispatchEvent(new Event('change'));
    await sleep(500);
    check('仅 5 星时只剩 BERT', graph.nodes.length === 1 && /BERT/.test(graph.nodes[0].paper.title || ''), 'nodes=' + graph.nodes.length);
    check('空态提示未误显示', document.querySelector('#graphEmpty').classList.contains('hidden'));
    // 构造空态：把 BERT 临时降为未评分
    await bridge.updatePaper(bert.id, { rating: 0 });
    await refreshData();
    gfilter.dispatchEvent(new Event('change'));
    await sleep(400);
    check('无匹配时显示空态提示', !document.querySelector('#graphEmpty').classList.contains('hidden'));
    check('空态下无节点', graph.nodes.length === 0, 'nodes=' + graph.nodes.length);
    await bridge.updatePaper(bert.id, { rating: 5 });
    await refreshData();
    gfilter.dispatchEvent(new Event('change'));
    await sleep(400);
    check('恢复后节点回归', graph.nodes.length === 1, 'nodes=' + graph.nodes.length);
    gfilter.value = 'all';
    gfilter.dispatchEvent(new Event('change'));
    await sleep(400);
    check('恢复全部节点', graph.nodes.length === state.papers.length, 'nodes=' + graph.nodes.length);
    const bertAuthors = (state.papers.find(p => p.id === bert.id) || {}).authors || [];
    const vitAuthors = (state.papers.find(p => p.id === vit.id) || {}).authors || [];
    await bridge.updatePaper(bert.id, { authors: ['Filter Alice', 'Filter Bob'] });
    await bridge.updatePaper(vit.id, { authors: ['Filter Carol'] });
    await refreshData();
    gfilter.dispatchEvent(new Event('change'));
    graph.opts.onSelect(bert.id, [bert.id]);
    document.querySelector('#graphSideAuthors .gs-author[data-author="Filter Alice"]').click();
    check('点击详情作者筛选图谱', graph.nodes.length === 1 && graph.nodes[0].id === bert.id);
    check('详情作者显示选中状态', document.querySelector('#graphSideAuthors .gs-author[data-author="Filter Alice"]').getAttribute('aria-pressed') === 'true');
    const authorMenu = document.querySelector('#graphAuthorFilter');
    authorMenu.open = true;
    const authorSearch = document.querySelector('#graphAuthorSearch');
    authorSearch.value = 'Filter Carol';
    authorSearch.dispatchEvent(new Event('input'));
    const carol = document.querySelector('#graphAuthorOptions input[value="Filter Carol"]');
    check('作者搜索定位候选项', !!carol && document.querySelectorAll('#graphAuthorOptions input').length === 1);
    carol.click();
    check('多选作者取并集', graph.nodes.length === 2 && graph.nodes.some(n => n.id === bert.id) && graph.nodes.some(n => n.id === vit.id));
    gfilter.value = '5';
    gfilter.dispatchEvent(new Event('change'));
    check('星级与作者筛选取交集', graph.nodes.length === 1 && graph.nodes[0].id === bert.id);
    document.querySelector('#graphAuthorClear').click();
    check('清除作者筛选保留星级条件', graph.nodes.length === 1 && graph.nodes[0].id === bert.id && state.graphFilters.authors.size === 0);
    gfilter.value = 'all';
    gfilter.dispatchEvent(new Event('change'));
    authorMenu.open = false;
    authorSearch.value = '';
    await bridge.updatePaper(bert.id, { authors: bertAuthors });
    await bridge.updatePaper(vit.id, { authors: vitAuthors });
    await refreshData();
    document.querySelector('#btnGraphBack').click();
    await sleep(250);

    // ---------- 11.4 标题 Markdown 渲染 ----------
    const { inlineMd } = await import('./markdown.js');
    check('行内 Markdown 与 LaTeX 解析', inlineMd('**粗** `码` *斜* ~~删~~') === '<strong>粗</strong> <code>码</code> <em>斜</em> <del>删</del>' && inlineMd('$E=mc^2$').includes('class="katex"') && inlineMd('`$x$`') === '<code>$x$</code>', inlineMd('$E=mc^2$').slice(0, 100));
    await bridge.updatePaper(attention.id, { title: '**Attention** Is All You Need' });
    await refreshData();
    renderLibrary();
    const attH3 = [...document.querySelectorAll('#libraryGrid .card h3')].find(h => h.textContent.includes('Attention'));
    check('卡片标题渲染 Markdown 加粗', !!attH3 && attH3.innerHTML.includes('<strong>Attention</strong>'), attH3 && attH3.innerHTML.slice(0, 60));
    await bridge.updatePaper(attention.id, { title: 'Attention Is All You Need' });
    await refreshData();
    renderLibrary();

    // ---------- 11.5 重复导入去重 ----------
    const dup = await bridge.importPaths([sampleDir + '/attention.pdf']);
    check('重复导入自动去重', dup.results[0] && dup.results[0].duplicate === true, JSON.stringify(dup.results[0] && dup.results[0].duplicate));

    // ---------- 11.6 链接下载导入（arXiv，需网络；失败则记为跳过） ----------
    const urlRes = await bridge.importUrl('https://arxiv.org/abs/1706.03762');
    if (urlRes.ok && urlRes.paper) {
      check('链接下载导入 (arXiv)', true, urlRes.paper.title);
      check('链接导入标题提取正确', /attention/i.test(urlRes.paper.title || ''), urlRes.paper.title);
      await refreshData();
      check('链接导入后入库', state.papers.length === 7, 'count=' + state.papers.length);
      // 清理：删除这篇论文（同时验证删除流程）
      const delOk = await bridge.removePaper(urlRes.paper.id, true);
      await refreshData();
      check('删除论文并清理关联', delOk && state.papers.length === 6, 'count=' + state.papers.length);
    } else {
      check('链接下载导入 (arXiv) [网络不可用，跳过]', true, urlRes.error || '');
    }

    // ---------- 11.7 主题切换 ----------
    showView('library');
    renderLibrary();
    const legendDots = () => Array.from(document.querySelectorAll('#graphLegend .dot')).map(d => d.style.background);
    const dotsDark = legendDots();
    document.querySelector('#btnTheme').click();
    check('切换到浅色主题', document.documentElement.dataset.theme === 'light');
    const lightMaterialStyle = getComputedStyle(document.documentElement);
    check('Material You 浅色主题使用指定令牌',
      lightMaterialStyle.getPropertyValue('--material-primary').trim().toUpperCase() === '#6750A4' &&
      lightMaterialStyle.getPropertyValue('--material-primary-container').trim().toUpperCase() === '#EADDFF' &&
      lightMaterialStyle.getPropertyValue('--material-surface').trim().toUpperCase() === '#FFFFFF' &&
      lightMaterialStyle.getPropertyValue('--material-radius').trim() === '28px' &&
      lightMaterialStyle.getPropertyValue('--material-elevation').trim() === '0 2px 8px rgba(29,25,43,.12)');
    const dotsLight = legendDots();
    check('图例圆点随主题切换变色', dotsLight.length === dotsDark.length && dotsLight.length > 0 && dotsLight.some((c, i) => c !== dotsDark[i]), (dotsDark[0] || '?') + ' -> ' + (dotsLight[0] || '?'));
    await sleep(300);
    await takeReadmeShot('06-light-theme');
    showView('graph');
    await sleep(800);
    await takeReadmeShot('07-graph-light');
    showView('library');
    document.querySelector('#btnTheme').click();
    check('切回深色主题', document.documentElement.dataset.theme === 'dark');
    check('图例圆点随主题切回', legendDots().join() === dotsDark.join());

    // ---------- 11.7b 中英双语切换 ----------
    document.querySelector('#btnLang').click();
    await sleep(350);
    check('切换到英文界面', document.documentElement.lang === 'en' && document.querySelector('#btnImport').textContent.includes('Import'), document.querySelector('#btnImport').textContent);
    const secTitleEn = document.querySelector('#libraryGrid .rating-section .rating-title');
    check('分区标题英文化', !!secTitleEn && !/[一-鿿]/.test(secTitleEn.textContent), secTitleEn && secTitleEn.textContent);
    await takeReadmeShot('07-english-ui');
    await openReader(attention.id);
    await sleep(120);
    check('英文阅读器返回按钮保留图标与英文文字', !!document.querySelector('#btnBackLib .ri-arrow-left-line') && document.querySelector('#btnBackLib').textContent.trim() === 'Library');
    document.querySelector('#btnLang').click();
    await sleep(350);
    check('切回中文界面并同步阅读器返回文字', document.documentElement.lang === 'zh-CN' && document.querySelector('#btnBackLib').textContent.trim() === '论文库');
    document.querySelector('#btnBackLib').click();
    await sleep(80);
    check('中文返回按钮保留导入文案', document.querySelector('#btnImport').textContent.includes('导入'));

    // ---------- 11.7c 摘要 Markdown 渲染与点击编辑 ----------
    const origAbstract = (await bridge.getPaper(attention.id)).abstract || '';
    await bridge.updatePaper(attention.id, { abstract: '**Transformer** 架构基于 `self-attention` 机制。' });
    await refreshData();
    await openReader(attention.id);
    await sleep(120);
    const absView = document.querySelector('#metaAbstractView');
    const absTa = document.querySelector('#metaAbstract');
    check('摘要以 Markdown 渲染显示', !!absView.querySelector('strong') && !!absView.querySelector('code'), absView.innerHTML.slice(0, 80));
    check('摘要编辑框默认隐藏', absTa.classList.contains('hidden') && !absView.classList.contains('hidden'));
    const longAbstract = '这是用于检查摘要完整显示的第一段文字，长度需要覆盖整个信息栏，并在正常系统字体下自然换行。'.repeat(3) + '\n\n第二段摘要同样完整显示，不设置折叠、滚动区域或固定高度。';
    await bridge.updatePaper(attention.id, { abstract: longAbstract });
    await refreshData();
    await openReader(attention.id);
    document.querySelector('.tabs .tab[data-tab="info"]').click();
    await sleep(60);
    const abstractMetrics = element => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height, fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight, lineHeight: style.lineHeight, padding: style.padding, borderColor: style.borderTopColor, backgroundColor: style.backgroundColor, overflow: style.overflow, maxHeight: style.maxHeight };
    };
    const abstractBeforeEdit = abstractMetrics(absView);
    absView.click();
    await sleep(20);
    check('点击摘要进入编辑态', !absTa.classList.contains('hidden') && absView.classList.contains('hidden'));
    const abstractAfterEdit = abstractMetrics(absTa);
    check('摘要完整展示且编辑切换保持文字位置与尺寸', ['x', 'y', 'width', 'height'].every(key => Math.abs(abstractAfterEdit[key] - abstractBeforeEdit[key]) < 0.1) && ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'padding'].every(key => abstractAfterEdit[key] === abstractBeforeEdit[key]) && abstractBeforeEdit.backgroundColor === 'rgba(0, 0, 0, 0)' && abstractBeforeEdit.overflow === 'visible' && abstractBeforeEdit.maxHeight === 'none' && abstractAfterEdit.borderColor !== abstractBeforeEdit.borderColor,
      JSON.stringify({ before: abstractBeforeEdit, after: abstractAfterEdit }));
    check('摘要编辑框随内容增高且不限高', abstractAfterEdit.maxHeight === 'none' && absTa.clientHeight >= absTa.scrollHeight - 1 && Math.abs(absTa.getBoundingClientRect().height - absTa.scrollHeight) <= 2,
      JSON.stringify({ height: absTa.clientHeight, content: absTa.scrollHeight, maxHeight: abstractAfterEdit.maxHeight }));
    absTa.value = '修改后的 **摘要**';
    absTa.dispatchEvent(new FocusEvent('blur'));
    await sleep(150);
    check('退出编辑自动保存摘要', (await bridge.getPaper(attention.id)).abstract === '修改后的 **摘要**');
    check('保存后摘要视图重新渲染', absView.querySelector('strong')?.textContent === '摘要' && absTa.classList.contains('hidden'), absView.innerHTML.slice(0, 80));
    await bridge.updatePaper(attention.id, { abstract: origAbstract });
    await refreshData();
    document.querySelector('#btnBackLib').click();
    await sleep(80);

    // ---------- 11.8 参考文献切分增强（无编号 / 作者-年份标签 / 去重） ----------
    const { splitReferenceEntriesWeb } = await import('./refs-web.js');
    const numbered = splitReferenceEntriesWeb('[1] A. Vaswani et al. Attention is all you need. NeurIPS 2017.\n[2] J. Devlin et al. BERT: pre-training of deep bidirectional transformers. NAACL 2019.');
    check('编号参考文献切分', numbered.length === 2, 'n=' + numbered.length);
    const alpha = splitReferenceEntriesWeb('[Vas17] A. Vaswani et al. Attention is all you need. NeurIPS.\n[Dev19] J. Devlin et al. BERT: pre-training of deep bidirectional transformers. NAACL.');
    check('作者-年份标签切分', alpha.length === 2, 'n=' + alpha.length);
    const unnum = splitReferenceEntriesWeb('Vaswani, A. and Shazeer, N. Attention is all you need. In NeurIPS 2017.\nDevlin, J. and Chang, M. BERT: pre-training of deep bidirectional transformers. In NAACL 2019.');
    check('无编号参考文献切分', unnum.length === 2, 'n=' + unnum.length);
    const dupRefs = splitReferenceEntriesWeb('[1] Vaswani et al. doi:10.48550/arXiv.1706.03762\n[2] Vaswani et al. https://doi.org/10.48550/arXiv.1706.03762');
    check('重复条目按 DOI 去重', dupRefs.length === 1, 'n=' + dupRefs.length);

    // ---------- 11.9 多论文库（左侧面板） ----------
    const libs0 = await bridge.listLibraries();
    check('默认论文库存在且名为 New Weave', libs0.libraries.length === 1 && libs0.libraries[0].name === 'New Weave', libs0.libraries[0] && libs0.libraries[0].name);
    document.querySelector('#btnLibCollapse').click();
    check('论文库面板收起', document.querySelector('#libSidebar').classList.contains('collapsed'));
    document.querySelector('#btnLibToggle').click();
    check('论文库面板展开', !document.querySelector('#libSidebar').classList.contains('collapsed'));
    // 新建（名称 + 简介）
    document.querySelector('#btnNewLibrary').click();
    await sleep(150);
    document.querySelector('#libNameInput').value = '综述专题';
    document.querySelector('#libDescInput').value = '综述写作参考';
    // 建库时直接在弹窗里选标志图标
    const emojiPick = [...document.querySelectorAll('#libEmojiRow .ep-item')].find(b => b.dataset.icon === '🧠');
    check('新建弹窗 emoji 选择行已渲染', !!emojiPick, 'n=' + document.querySelectorAll('#libEmojiRow .ep-item').length);
    emojiPick.click();
    document.querySelector('#libCreate').click();
    await sleep(500);
    check('新建论文库并切换', state.currentLibraryId !== libs0.current && state.papers.length === 0, 'papers=' + state.papers.length);
    check('建库时指定图标生效', (await bridge.listLibraries()).libraries.some(l => l.name === '综述专题' && l.icon === '🧠'));
    check('卡片显示简介', [...document.querySelectorAll('.lib-card .lc-desc')].some(d => d.textContent === '综述写作参考'));
    check('当前库卡片高亮', !!document.querySelector('.lib-card.current') && document.querySelector('.lib-card.current').dataset.id === state.currentLibraryId);
    // 新库导入同一文件 → 全局复用同一论文 id（不重复存储）
    const reuseRes = await bridge.importPaths([sampleDir + '/attention.pdf']);
    await refreshData();
    check('跨库导入复用同一论文 id', !!reuseRes.results[0].reused && state.papers.length === 1 && state.papers[0].id === attention.id,
      JSON.stringify({ reused: reuseRes.results[0].reused, sameId: state.papers[0] && state.papers[0].id === attention.id }));
    const orphanVariantPath = await bridge.selftestMakeVariant('s2s.pdf');
    const orphanImport = await bridge.importPaths([orphanVariantPath]);
    if (orphanImport.results[0] && orphanImport.results[0].conflict) await bridge.resolveImport(orphanImport.results[0].conflict.token, 'new');
    await refreshData();
    check('第二论文库包含一篇默认库没有的全新记录', state.papers.length === 2 && state.papers[1].id !== attention.id && /Sequence to Sequence/i.test(state.papers[1].title || ''));
    // 编辑名称
    const curLibId = state.currentLibraryId;
    const curCard = [...document.querySelectorAll('.lib-card')].find(c => c.dataset.id === curLibId);
    check('边栏论文库卡片仅保留收藏星号', curCard.querySelectorAll('button').length === 1 && !!curCard.querySelector('.lc-pin') && !curCard.querySelector('.lc-edit') && !curCard.querySelector('.lc-del'));
    check('收藏星号与篇数关联数位于同一行', !!curCard.querySelector('.lc-foot > .lc-pin'));
    check('标题不再为旧操作列预留空白', getComputedStyle(curCard.querySelector('.lc-head')).paddingRight === '0px');
    // 名称编辑与删除仍由顶部横幅提供
    document.querySelector('#libBannerName').click();
    await sleep(150);
    const nameInput = document.querySelector('.lb-edit-name');
    nameInput.value = '综述专题·改';
    nameInput.blur();
    await sleep(400);
    check('编辑名称保存', (await bridge.listLibraries()).libraries.some(l => l.name === '综述专题·改'));
    await bridge.updateLibrary(curLibId, { name: '超长论文库名称'.repeat(6) });
    await refreshData();
    const wideCard = [...document.querySelectorAll('.lib-card')].find(c => c.dataset.id === curLibId);
    const wideCardRect = wideCard.getBoundingClientRect();
    const wideHeadRect = wideCard.querySelector('.lc-head').getBoundingClientRect();
    const wideNameRect = wideCard.querySelector('.lc-name').getBoundingClientRect();
    const wideCardStyle = getComputedStyle(wideCard);
    check('长标题随卡片宽度换行并保留边缘间隔', wideCard.scrollWidth <= wideCard.clientWidth + 1 && wideNameRect.left >= wideHeadRect.left && wideNameRect.right <= wideHeadRect.right + 1 && wideNameRect.right <= wideCardRect.right - parseFloat(wideCardStyle.paddingRight) + 1 && parseFloat(wideCardStyle.paddingLeft) >= 10 && parseFloat(wideCardStyle.paddingRight) >= 10,
      `card=${wideCard.scrollWidth}/${wideCard.clientWidth} headRight=${wideHeadRect.right} nameRight=${wideNameRect.right} cardRight=${wideCardRect.right}`);
    await bridge.updateLibrary(curLibId, { name: '综述专题·改' });
    await refreshData();
    // 星标置顶：把默认库置顶后应排在首位
    const defCard = [...document.querySelectorAll('.lib-card')].find(c => c.dataset.id === libs0.current);
    defCard.querySelector('.lc-pin').click();
    await sleep(350);
    check('星标置顶后排在首位', document.querySelector('.lib-card').dataset.id === libs0.current);
    // 拖拽排序（经接口验证持久化与 UI 反映）
    const idsNow = (await bridge.listLibraries()).libraries.map(l => l.id);
    await bridge.reorderLibraries([...idsNow].reverse());
    await sleep(100);
    const afterOrder = (await bridge.listLibraries()).libraries.map(l => l.id);
    check('拖拽排序接口生效', afterOrder[0] === idsNow[idsNow.length - 1], afterOrder.join(','));
    // 删除：弹窗输名确认
    document.querySelector('#libBannerDelete').click();
    await sleep(150);
    check('删除弹窗出现且按钮禁用', !document.querySelector('#libDeleteModal').classList.contains('hidden') && document.querySelector('#libDeleteGo').disabled);
    const delInput = document.querySelector('#libDeleteInput');
    delInput.value = '错误名称';
    delInput.dispatchEvent(new Event('input'));
    check('名称不一致不可删除', document.querySelector('#libDeleteGo').disabled);
    delInput.value = '综述专题·改';
    delInput.dispatchEvent(new Event('input'));
    check('名称一致后可删除', !document.querySelector('#libDeleteGo').disabled);
    document.querySelector('#libDeleteGo').click();
    await sleep(500);
    check('删除后回到默认库', state.currentLibraryId === libs0.current && state.papers.length === 6, 'papers=' + state.papers.length);

    // ---------- 11.9a 全部已下载：跨库并保留未入库论文 ----------
    document.querySelector('#btnAllPapers').click();
    await sleep(500);
    check('全部已下载独立于当前论文库', state.libraryScope === 'all' && state.papers.length === 7, 'papers=' + state.papers.length);
    check('全部视图包含未加入任何库的论文', state.papers.some(p => !(p.libraryIds || []).length) && document.querySelector('#libraryGrid').textContent.includes('未加入论文库'));
    check('全部视图汇总跨库引用关系', state.links.length >= 5, 'links=' + state.links.length);
    document.querySelector(`.lib-card[data-id="${libs0.current}"]`).click();
    await sleep(400);
    check('从全部视图切回当前论文库', state.libraryScope === 'current' && state.papers.length === 6, 'papers=' + state.papers.length);

    // ---------- 11.9b 论文库 banner / 标志图标 / 折叠 emoji 栏 ----------
    await bridge.updateLibrary(libs0.current, { icon: '🤖' });
    await refreshData();
    check('库标志图标持久化', (await bridge.listLibraries()).libraries[0].icon === '🤖');
    check('banner 显示 Remix 图标与名称', !!document.querySelector('#libBannerIcon .ri-robot-2-line') && document.querySelector('#libBannerName').textContent === 'New Weave',
      document.querySelector('#libBannerIcon').textContent + '/' + document.querySelector('#libBannerName').textContent);
    check('折叠栏 emoji 列表已渲染', document.querySelectorAll('#libRailIcons .rail-lib').length === 1);
    // banner 点击编辑简介
    document.querySelector('#libBannerDesc').click();
    await sleep(150);
    const descEdit = document.querySelector('.lb-edit-desc');
    check('banner 简介进入编辑态', !!descEdit);
    descEdit.value = '默认库简介';
    await refreshData();
    check('内联编辑期间刷新不破坏输入框', document.querySelector('.lb-edit-desc') === descEdit && descEdit.value === '默认库简介');
    descEdit.focus();
    descEdit.blur();
    await sleep(400);
    check('banner 编辑简介保存', (await bridge.listLibraries()).libraries[0].desc === '默认库简介');
    // banner 星标切换 → 出现星标分隔线（先复位为未星标再点击）
    await bridge.updateLibrary(libs0.current, { pinned: false });
    await refreshData();
    document.querySelector('#libBannerStar').click();
    await sleep(350);
    check('banner 星标置顶生效且有分隔线', (await bridge.listLibraries()).libraries[0].pinned === true && !!document.querySelector('.lib-sep.show'));
    // 恢复默认，避免影响后续用例
    await bridge.updateLibrary(libs0.current, { icon: '', pinned: false, desc: '' });
    await refreshData();

    // ---------- 11.10 导入冲突确认弹窗 ----------
    const variantPath = await bridge.selftestMakeVariant('bert.pdf');
    const varRes = await bridge.importPaths([variantPath]);
    check('疑似重复返回冲突候选', !!(varRes.results[0] && varRes.results[0].conflict), JSON.stringify(Object.keys(varRes.results[0] || {})));
    const pending = window.__pg.resolveConflicts(varRes.results); // 触发弹窗
    await sleep(350);
    check('冲突确认弹窗出现', !document.querySelector('#conflictModal').classList.contains('hidden'));
    document.querySelector('#conflictMerge').click();
    await pending;
    await refreshData();
    check('确认复用后论文数不变', state.papers.length === 6, 'count=' + state.papers.length);

    // ---------- 11.11 统一导入弹窗 ----------
    document.querySelector('#btnImport').click();
    await sleep(150);
    check('统一导入弹窗打开', !document.querySelector('#importModal').classList.contains('hidden'));
    check('弹窗含拖放区与链接输入', !!document.querySelector('#importDrop') && !!document.querySelector('#urlInput'));
    const originalImportUrls = bridge.importUrls;
    let importBatchCalls = 0;
    bridge.importUrls = async (urls, operationId) => {
      importBatchCalls++;
      window.__pg.handleImportProgress({ operationId, key: urls[0], currentItem: urls[0], status: 'start', current: 0, total: 2, active: 2, pending: 0, concurrency: 2, note: '下载中…' });
      window.__pg.handleImportProgress({ operationId, key: urls[1], currentItem: urls[1], status: 'success', current: 2, total: 2, active: 0, pending: 0, concurrency: 2, note: '完成 ✓' });
      return { ok: true, results: urls.map(() => ({ paper: attention, duplicate: true })) };
    };
    document.querySelector('#urlInput').value = 'https://example.test/a.pdf\nhttps://example.test/b.pdf';
    document.querySelector('#importGo').click();
    await sleep(600);
    check('多链接通过一次批量接口并行导入', importBatchCalls === 1, 'calls=' + importBatchCalls);
    check('导入弹窗显示批次并发与完成数', document.querySelector('#urlProgress').textContent.includes('2 / 2') && document.querySelector('#urlProgress').textContent.includes('并发 2'), document.querySelector('#urlProgress').textContent);
    bridge.importUrls = originalImportUrls;
    document.querySelector('#importCancel').click();
    check('导入弹窗关闭', document.querySelector('#importModal').classList.contains('hidden'));

    // ---------- 11.12 低分辨率与窗口缩放 ----------
    const layoutRect = (el) => {
      if (!el || el.classList.contains('hidden')) return null;
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return null;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    };
    const layoutOverlap = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 2
      && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2;
    const checkLayoutPairs = (name, selectors) => {
      const pairs = selectors.map(s => [s, layoutRect(document.querySelector(s))]).filter(x => x[1]);
      const collisions = [];
      for (let i = 0; i < pairs.length; i++) for (let j = i + 1; j < pairs.length; j++) {
        if (layoutOverlap(pairs[i][1], pairs[j][1])) collisions.push(pairs[i][0] + ' × ' + pairs[j][0]);
      }
      check(name, collisions.length === 0, collisions.join(' | '));
    };
    const checkViewport = async (width, height) => {
      const viewport = await bridge.selftestViewport(width, height);
      await sleep(350);
      check(`视口可缩放到 ${width}×${height}`, window.innerWidth === width && window.innerHeight === height,
        `actual=${window.innerWidth}×${window.innerHeight}`);
      check(`菜单栏在窗口创建时隐藏 ${width}×${height}`, viewport.menuBarAutoHide && !viewport.menuBarVisible,
        `autoHide=${viewport.menuBarAutoHide} visible=${viewport.menuBarVisible}`);
      check(`窗口不使用系统原生边框 ${width}×${height}`, viewport.frame === false, `frame=${viewport.frame}`);
      const appRect = document.querySelector('#app').getBoundingClientRect();
      const topbarRect = document.querySelector('#topbar').getBoundingClientRect();
      check(`缩放后顶栏完整显示 ${width}×${height}`, appRect.top === 0 && topbarRect.top === 0 && topbarRect.bottom <= window.innerHeight,
        `app=${appRect.top},${appRect.bottom} topbar=${topbarRect.top},${topbarRect.bottom} viewport=${window.innerHeight} scroll=${window.scrollY}`);
      checkLayoutPairs(`顶栏无重叠 ${width}×${height}`, ['.brand', '.search-wrap', '.top-actions', '#windowControls']);
      check(`窗口控制按钮未挤出屏幕 ${width}×${height}`, [...document.querySelectorAll('#windowControls button')].every(button => {
        const rect = button.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= width;
      }));
      check(`页面无横向溢出 ${width}×${height}`, document.documentElement.scrollWidth <= width && document.body.scrollWidth <= width,
        `html=${document.documentElement.scrollWidth} body=${document.body.scrollWidth}`);

      showView('library');
      setLibSidebarCollapsedForTest(false);
      renderLibrary();
      await sleep(200);
      check(`论文库视图无外层留白 ${width}×${height}`, ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'].every(key => parseFloat(getComputedStyle(document.querySelector('#libraryView'))[key]) === 0));
      checkLayoutPairs(`论文库工具栏无重叠 ${width}×${height}`, ['#libraryStats', '.sort-label', '#btnDiscover', '#btnBulkMode', '#btnImport', '#btnNotes', '#btnGraphFromLib']);
      const toolbarButtons = [...document.querySelectorAll('#libraryToolbar button')].map(layoutRect).filter(Boolean);
      check(`论文库工具按钮未挤出屏幕 ${width}×${height}`, toolbarButtons.every(r => r.left >= 0 && r.right <= width),
        toolbarButtons.map(r => `${r.left.toFixed(0)}..${r.right.toFixed(0)}`).join(' | '));
      if (width === 800) await takeReadmeShot('12-responsive-library');

      showView('graph');
      document.querySelector('#graphSide').classList.add('hidden');
      document.querySelector('#graphHopCtl').classList.add('hidden');
      await sleep(250);
      checkLayoutPairs(`图谱网络控件无重叠 ${width}×${height}`, ['.graph-back', '.graph-mode-switch', '.graph-filter', '#graphLegend']);
      const graphTopHeights = ['.graph-back', '.graph-mode-switch', '.graph-filter'].map(sel => layoutRect(document.querySelector(sel)));
      check(`图谱顶部控件同高对齐 ${width}×${height}`, graphTopHeights.every(r => r && Math.abs(r.height - graphTopHeights[0].height) < 1),
        graphTopHeights.map(r => r && r.height.toFixed(1)).join(' | '));
      document.querySelector('[data-graph-mode="timeline"]').click();
      await sleep(250);
      checkLayoutPairs(`图谱时间线控件无重叠 ${width}×${height}`, ['.graph-back', '.graph-mode-switch', '.graph-filter', '#graphLegend', '.graph-timeline-ruler', '.graph-timeline-ctl']);
      if (width === 800) await takeReadmeShot('12-responsive-graph');
      document.querySelector('[data-graph-mode="network"]').click();
      await openReader(attention.id);
      await sleep(350);
      checkLayoutPairs(`阅读器工具栏无重叠 ${width}×${height}`, ['#btnBackLib', '.reader-title']);
      check(`阅读工具在小窗口仍位于左侧栏 ${width}×${height}`, document.querySelector('.reader-controls').parentElement.id === 'outlineRail'
        && getComputedStyle(document.querySelector('.reader-controls')).flexDirection === 'column');
      const readerBodyRect = layoutRect(document.querySelector('#readerBody'));
      const pdfRect = layoutRect(document.querySelector('#pdfScroll'));
      const panelRect = layoutRect(document.querySelector('#readerPanel'));
      check(`阅读器底部无多余留白 ${width}×${height}`, parseFloat(getComputedStyle(document.querySelector('#pdfScroll')).paddingBottom) === 0);
      check(`阅读器正文保持可用宽度 ${width}×${height}`, pdfRect && pdfRect.width >= Math.min(280, width * .45),
        pdfRect && `pdfWidth=${pdfRect.width.toFixed(1)}`);
      check(`阅读器侧栏不挤压正文 ${width}×${height}`, !panelRect || !readerBodyRect || Math.abs(pdfRect.right - readerBodyRect.right) < 2 || width > 900,
        panelRect && `pdfRight=${pdfRect.right.toFixed(1)} bodyRight=${readerBodyRect.right.toFixed(1)} panel=${getComputedStyle(document.querySelector('#readerPanel')).position}`);
      check(`阅读器按钮文字不纵向换行 ${width}×${height}`, [...document.querySelectorAll('#readerHeader button, .reader-controls button')].every(el => getComputedStyle(el).whiteSpace === 'nowrap'));
      if (width === 800) await takeReadmeShot('12-responsive-reader');
      if (width === 640) await takeReadmeShot('12-responsive-reader-640');

      document.querySelector('#btnSettings').click();
      await sleep(100);
      const modalRect = layoutRect(document.querySelector('#settingsModal .modal-card'));
      check(`设置弹窗完整落在视口内 ${width}×${height}`, modalRect && modalRect.left >= 0 && modalRect.top >= 0 && modalRect.right <= width && modalRect.bottom <= height,
        modalRect && `${modalRect.left.toFixed(0)},${modalRect.top.toFixed(0)}..${modalRect.right.toFixed(0)},${modalRect.bottom.toFixed(0)}`);
      document.querySelector('#settingsClose').click();
      showView('library');
    };
    const setLibSidebarCollapsedForTest = (collapsed) => {
      document.querySelector('#libSidebar').classList.toggle('collapsed', collapsed);
    };
    for (const [width, height] of [[960, 620], [800, 600], [640, 480]]) {
      await checkViewport(width, height);
    }
    await bridge.selftestViewport(1440, 920);

    // ---------- 12. 数据持久化 ----------
    await refreshData();
    check('刷新后数据完整', state.papers.length === 6 && state.links.length >= 5);
  } catch (e) {
    check('自测异常终止', false, e.message + '\n' + (e.stack || '').slice(0, 400));
  }

  const report = {
    ok: results.every(r => r.pass),
    total: results.length,
    passed: results.filter(r => r.pass).length,
    results,
  };
  await bridge.selftestReport(report);
}
