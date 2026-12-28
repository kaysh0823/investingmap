/* investingmap-cross-sector-v1 */
    function imInitialLang(fallback) {
      try {
        const q = new URLSearchParams(window.location.search).get('lang');
        if (q === 'en' || q === 'ko') return q;
        const s = localStorage.getItem('im_lang');
        if (s === 'en' || s === 'ko') return s;
      } catch (e) { }
      return fallback;
    }

    let lang = imInitialLang('ko');
    let imQuotesAsOf = '';
    let imQuotesRegularSession = null;
    let imQuotesError = '';
    function updateQuotesAsofDisplay() {
      var el = document.getElementById('quotes-asof');
      if (!el) return;
      if (imQuotesError) {
        el.textContent = imQuotesError;
        return;
      }
      var text = (window.InvestingMapLiveQuotes && InvestingMapLiveQuotes.formatQuotesAsofDisplay)
        ? InvestingMapLiveQuotes.formatQuotesAsofDisplay(imQuotesAsOf, imQuotesRegularSession, lang)
        : '';
      el.textContent = text;
    }
    // Representative programs and products, including companies outside drug discovery.
    // Each entry stores Korean label, English label and exchange tickers.
    const bioAreas = [
      ['항암제','Oncology','068270 128940 000100 028300 141080 298380 310210 039200 0009K0 048410 476060 476830 115180 174900 358570 052020 187660 372320 475830 950210 215600'],
      ['비만치료제','Obesity','068270 128940 000250 087010 347850 226950 456160 170900'],
      ['당뇨치료제','Diabetes','128940 069620 170900'],
      ['뇌·신경계','Neurology','326030 298380 456160 317450'],
      ['자가면역·염증','Autoimmune & inflammatory','068270 009420 068760 039200 358570 397030'],
      ['희귀질환','Rare diseases','140410'],
      ['심혈관','Cardiovascular','140410 003850 005690'],
      ['간·대사질환','Liver & metabolic','347850 226950 128940 170900'],
      ['근골격계','Musculoskeletal','007390 950160 078160'],
      ['안과','Ophthalmology','950260 000250 196170'],
      ['감염병','Infectious diseases','048410 115180 302440 019170'],
      ['소화기','Gastrointestinal','069620 195940 476060 170900'],
      ['신약개발 플랫폼','Drug discovery platforms','196170 128940 141080 298380 087010 226950 0009K0 468530 456160 476830 397030 475830 389470']
    ];
    const bioTech = [
      ['ADC','ADC','068270 128940 141080 298380 0009K0 115180 475830'],
      ['이중항체','Bispecific antibodies','298380 174900 397030'],
      ['CAR-T','CAR-T','174900 372320'],
      ['RNA 치료제','RNA therapeutics','226950 476830'],
      ['세포·유전자 치료제','Cell & gene therapy','007390 950160 085660 476830 005690 174900 372320 078160'],
      ['장기지속형 주사제','Long-acting injectables','128940 087010 456160'],
      ['AI 신약개발','AI drug discovery','170900'],
      ['약물전달','Drug delivery','196170 087010 298380 456160 389470'],
      ['GLP-1','GLP-1','128940 000250 087010 347850 456160 170900']
    ];
    const bioGroups = [bioAreas, bioTech];
    const bioSelected = [new Set(), new Set()];
    // Keep legacy product text and keyword searches consistent with the classifications.
    const bioProfiles = {
      '047920': ['전문·일반의약품', 'Prescription & OTC medicines', '전문의약품 및 일반의약품 제조·판매', 'Manufacturing and sales of prescription and OTC medicines'],
      '207940': ["바이오의약품 위탁개발·생산","Biologics CDMO","항체의약품 공정 개발 및 위탁생산","Antibody process development and contract manufacturing"],
      '0126Z0': ["바이오 지주","Biotech holding company","바이오시밀러 사업 및 신약개발 자회사 관리","Biosimilar and drug development subsidiaries"],
      '008930': ["제약 지주","Pharmaceutical holding company","한미약품그룹 지주사업 및 헬스케어","Hanmi group holding operations and healthcare"],
      '237690': ["원료의약품 위탁개발·생산","API CDMO","올리고뉴클레오타이드 합성 및 위탁생산","Oligonucleotide synthesis and manufacturing"],
      '006280': ["백신·혈액제제","Vaccines & plasma products","면역글로불린 등 혈액제제와 백신","Immunoglobulins, other plasma products and vaccines"],
      '127120': ["유전체 분석·영구자석","Genomics & magnets","유전체 분석 서비스 및 희토류 영구자석 사업","Genomic analysis and rare-earth magnets"],
      '003090': ["제약 지주","Pharmaceutical holding company","대웅제약 등 제약 계열사 관리","Holding operations for Daewoong Pharmaceutical and affiliates"],
      '185750': ["종합제약","Integrated pharmaceuticals","전문의약품 제조 및 신약 연구개발","Prescription medicines and new drug research"],
      '445680': ["세포 처리·분석 장비","Cell processing equipment","세포 전처리·분석 자동화 장비","Automated cell preparation and analysis instruments"],
      '041960': ["동물의약품·신약개발","Veterinary medicines & drug research","동물용 의약품 제조 및 신약 연구","Veterinary pharmaceuticals and drug development"],
      '001060': ["종합제약","Integrated pharmaceuticals","리바로 등 전문의약품과 수액제","Prescription medicines including Livalo and infusion solutions"],
      '249420': ["종합제약","Integrated pharmaceuticals","전문의약품·일반의약품 및 제네릭","Prescription, OTC and generic medicines"],
      '005250': ["바이오 지주","Biotech holding company","녹십자 등 헬스케어 계열사 관리","Holding operations for GC Biopharma and affiliates"],
      '003000': ["종합제약","Integrated pharmaceuticals","전문의약품 및 일반의약품 제조·판매","Prescription and OTC medicines"],
      '004310': ["전문·일반의약품","Prescription & OTC medicines","의약품·건강음료·화장품","Medicines, health drinks and cosmetics"],
      '096760': ["제약 지주","Pharmaceutical holding company","JW중외제약 등 헬스케어 계열사 관리","Holding operations for JW Pharmaceutical and affiliates"],
      '206650': ["백신·바이오의약품","Vaccines & biologics","경구용 콜레라 백신 및 바이오의약품 위탁생산","Oral cholera vaccines and biologics manufacturing"],
      '009290': ["제약·헬스케어","Medicines & healthcare","의약품 및 건강음료","Pharmaceuticals and health drinks"],
      '068270': ["항암제","Oncology","바이오시밀러 및 항체약물접합체 연구","Biosimilars and antibody-drug conjugate research"],
      '196170': ["안과","Ophthalmology","ALT-B4 기반 피하주사 제형 전환 기술","ALT-B4 technology for subcutaneous formulations"],
      '326030': ["뇌·신경계","Neurology","세노바메이트 등 뇌전증 치료제","Epilepsy medicines including cenobamate"],
      '000100': ["항암제","Oncology","렉라자 등 전문의약품과 신약 연구","Prescription medicines including lazertinib and drug research"],
      '028300': ["항암제","Oncology","리보세라닙 기반 항암제 개발","Rivoceranib oncology development"],
      '000250': ["비만치료제","Obesity","안과용 의약품 및 GLP-1 제형 연구","Ophthalmic medicines and GLP-1 formulation research"],
      '087010': ["비만치료제","Obesity","장기지속형 펩타이드 주사제 개발","Long-acting peptide injectable development"],
      '298380': ["항암제","Oncology","이중항체 및 뇌혈관장벽 전달 플랫폼","Bispecific antibodies and blood-brain barrier delivery platforms"],
      '141080': ["항암제","Oncology","ConjuAll 기반 항체약물접합체 개발","ConjuAll antibody-drug conjugate technology"],
      '302440': ["감염병","Infectious diseases","독감 백신 등 백신 개발 및 위탁생산","Vaccine development and manufacturing including influenza vaccines"],
      '226950': ["비만치료제","Obesity","siRNA 기반 유전자 발현 억제 치료제 개발","Development of siRNA gene-silencing therapies"],
      '009420': ["자가면역·염증","Autoimmune & inflammatory","HL161 계열 자가면역질환 항체 치료제 개발","HL161 antibody programs for autoimmune disease"],
      '310210': ["항암제","Oncology","EGFR 등 표적항암제 개발","Targeted oncology research including EGFR inhibitors"],
      '347850': ["비만치료제","Obesity","DD01 등 대사질환 치료제 개발","Metabolic disease programs including DD01"],
      '068760': ["자가면역·염증","Autoimmune & inflammatory","바이오시밀러 국내 판매 및 의약품 생산","Domestic biosimilar sales and pharmaceutical manufacturing"],
      '007390': ["근골격계","Musculoskeletal","줄기세포 기반 재생의학 연구","Stem cell research in regenerative medicine"],
      '0009K0': ["항암제","Oncology","항체약물접합체 기반 항암제 개발","Antibody-drug conjugates for oncology"],
      '039200': ["항암제","Oncology","표적항암제 및 면역질환 치료제 연구","Targeted oncology and immune disease research"],
      '950160': ["근골격계","Musculoskeletal","골관절염 세포·유전자 치료제 TG-C 연구","TG-C cell and gene therapy research for osteoarthritis"],
      '069620': ["당뇨치료제","Diabetes","나보타·펙수클루 등 의약품","Medicines including Nabota and Fexuclue"],
      '195940': ["소화기","Gastrointestinal","케이캡 등 소화기계 전문의약품","Gastrointestinal medicines including K-CAB"],
      '950260': ["안과","Ophthalmology","망막질환 치료제 연구개발","Retinal disease drug research"],
      '475830': ["항암제","Oncology","항체를 이용한 표적 단백질 분해 치료제 개발","Antibody-based targeted protein degradation"],
      '476830': ["항암제","Oncology","RNA 치환 효소 기반 유전자 치료제 개발","RNA trans-splicing ribozyme therapeutics"],
      '005690': ["심혈관","Cardiovascular","줄기세포 치료제 및 원료의약품","Stem cell therapies and pharmaceutical ingredients"],
      '085660': ["세포·유전자 치료제","Cell & gene therapy","세포치료제 연구 및 세포배양","Cell therapy research and cell culture"],
      '003850': ["심혈관","Cardiovascular","카나브 등 고혈압 치료제","Hypertension medicines including Kanarb"],
      '048410': ["항암제","Oncology","항바이러스제 및 항암제 개발","Antiviral and oncology drug development"],
      '317450': ["뇌·신경계","Neurology","정신건강의학과·신경계 전문의약품","Psychiatric and neurological medicines"],
      '358570': ["항암제","Oncology","면역항암제 및 알레르기 치료제 연구","Immuno-oncology and allergy drug research"],
      '456160': ["비만치료제","Obesity","지속형 주사제 및 약물전달 기술","Long-acting injectables and drug delivery"],
      '397030': ["자가면역·염증","Autoimmune & inflammatory","항체 기반 신약 및 약효 지속 기술","Antibody therapeutics and half-life extension"],
      '019170': ["감염병","Infectious diseases","전문의약품 및 원료의약품","Prescription medicines and pharmaceutical ingredients"],
      '052020': ["항암제","Oncology","면역관문 표적 항암제 연구","Immune checkpoint drug research"],
      '174900': ["항암제","Oncology","항체의약품 및 CAR-T 세포치료제 연구","Antibody medicines and CAR-T research"],
      '468530': ["신약개발 플랫폼","Drug discovery platforms","단백질 상호작용 분석 플랫폼","Protein interaction analysis platform"],
      '950210': ["항암제","Oncology","트라스투주맙 등 항체 바이오시밀러 개발","Antibody biosimilars including trastuzumab"],
      '078160': ["근골격계","Musculoskeletal","카티스템 등 연골 재생 세포치료제","Cartilage repair cell therapies including Cartistem"],
      '170900': ["비만치료제","Obesity","슈가논·스티렌 등 전문의약품과 신약 연구","Prescription medicines including Suganon and Stillen, and drug research"],
      '389470': ["신약개발 플랫폼","Drug discovery platforms","장기지속형 주사제 등 약물전달 기술","Drug delivery technology for long-acting injectables"],
      '372320': ["항암제","Oncology","CAR-T 기반 항암 세포치료제 개발","CAR-T cell therapy development for cancer"],
      '215600': ["항암제","Oncology","종양용해 바이러스 기반 항암제 개발","Oncolytic virus cancer therapy research"],
      '000640': ['일반의약품·소비자 헬스케어', 'OTC & consumer healthcare', '박카스·판피린 등 소비자 헬스케어 사업 및 지주사업', 'Consumer healthcare including Bacchus and Panpyrin, and holding operations'],
      '086450': ['의약품·더마코스메틱', 'Pharmaceuticals & dermocosmetics', '마데카솔·인사돌 등 의약품 및 센텔리안24 화장품', 'Madecassol and Insadol medicines, and Centellian24 cosmetics'],
      '128940': ['전문의약품·신약개발', 'Prescription medicines & drug development', '로수젯·아모잘탄 등 전문의약품 및 장기지속형 신약 연구', 'Prescription medicines including Rosuzet and Amosartan, and long-acting drug research'],
      '140410': ['희귀 심장질환', 'Rare cardiac disease', '폰탄 수술 환자 대상 유데나필', 'Udenafil for Fontan patients'],
      '115180': ['항암·감염병', 'Oncology & infections', 'Q901 항암제, ADC 및 텔라세벡', 'Q901, ADC programs and telacebec'],
      '187660': ['항암·임상시험 수탁', 'Oncology & CRO', '항암제 개발 및 임상시험 수탁', 'Oncology development and clinical research services'],
      '476060': ['소화기·항암', 'Gastroenterology & oncology', '자큐보 및 항암제 파이프라인', 'Zastaprazan and oncology programs']
    };
    for (const company of koreanCompanies) {
      const profile = bioProfiles[company.ticker];
      if (profile) [company.semType, company.semTypeEn, company.products, company.productsEn] = profile;
      company.bioTags = bioGroups.map(group => group.filter(tag => tag[2].split(' ').includes(company.ticker)));
    }
    function bioMatches(company) {
      return bioSelected.every((set, i) => !set.size || company.bioTags[i].some(tag => set.has(tag)));
    }
    function bioCompanies() {
      return koreanCompanies.filter(bioMatches);
    }
    function bioLabel(tag) { return tag[lang === 'en' ? 1 : 0]; }
    // Keep highlights across SVG redraws without changing the treemap input or layout.
    function highlightBioTiles(matches) {
      const selectors = matches.filter(c => /^[A-Z0-9]{6}$/.test(c.ticker))
        .map(c => '[data-ticker="' + c.ticker + '"]');
      document.getElementById('bio-tile-highlights').textContent = selectors.length
        ? '#heatmap-root .hm-tile:is(' + selectors.join(',') + ') > rect:first-of-type {' +
          'stroke:#ffdf40;stroke-width:4px;outline:1px solid #172033;outline-offset:-4px}'
        : '';
    }
    function buildBioFilters() {
      const panel = document.getElementById('bio-filters');
      const en = lang === 'en';
      const chosen = bioSelected.flatMap(set => Array.from(set, bioLabel));
      highlightBioTiles(chosen.length ? bioCompanies() : []);
      panel.querySelector('.bio-heading').textContent = (en ? 'Therapeutic areas & technologies' : '치료 분야 · 기술 태그')
        + (chosen.length ? '  ·  ' + chosen.join(', ') + ' (' + bioCompanies().length + ')' : '');
      const options = panel.querySelector('.bio-options');
      options.innerHTML = bioGroups.map((group, i) => {
        const title = i ? (en ? 'Technology' : '기술') : (en ? 'Therapeutic area' : '치료 분야');
        return '<div role="group" aria-label="' + title + '"><strong>' + title + '</strong>' +
          group.map((tag, j) => '<button type="button" data-key="' + i + '-' + j + '" aria-pressed="' +
            bioSelected[i].has(tag) + '">' + bioLabel(tag) + '</button>').join('') + '</div>';
      }).join('') + '<div><button type="button" data-key="reset">' + (en ? 'Reset tags' : '태그 초기화') +
        '</button>' + (en ? 'Any within each group, both groups combined.' : '그룹 안에서는 하나 이상, 두 그룹은 모두 일치하는 기업을 표시합니다.') + '</div>';
      if (chosen.length && !bioCompanies().length) {
        options.innerHTML += '<div role="status">' + (en ? 'No matching companies.' : '조건에 맞는 기업이 없습니다.') + '</div>';
      }
      options.onclick = event => {
        const key = event.target.dataset.key;
        if (!key) return;
        if (key === 'reset') bioSelected.forEach(set => set.clear());
        else {
          const [i,j] = key.split('-');
          const tag = bioGroups[i][j], set = bioSelected[i];
          if (!set.delete(tag)) set.add(tag);
        }
        buildBioFilters();
        options.querySelector('[data-key="' + key + '"]').focus({preventScroll:true});
        renderTable();
        const active = document.querySelector('.tab-content.active')?.id;
        const views = {'tab-momentum':renderMomentum,
          'tab-supply-matrix':renderSupplyMatrix, 'tab-volatility':renderVolatility,
          'tab-volatility-candles':renderVolatilityCandles, 'tab-perfcalendar':renderPerfCalendar,
          'tab-valuation':renderValuation};
        if (views[active]) views[active]();
      };
    }
    let selectedChains = new Set(), currentMarket = 'all', searchTerm = '', sortKey = 'quotePosition', sortDir = -1;

    function chainMatchesFilter(companyChain, filter) {
      if (filter === 'all') return true;
      if (!companyChain) return false;
      return companyChain === filter;
    }

    let imKrwPerUsd = 1400;
    function loadFx() {
      var ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var tid = ac ? setTimeout(function () { try { ac.abort(); } catch (e) {} }, 5000) : null;
      return fetch('/api/fx', { cache: 'no-store', signal: ac ? ac.signal : undefined })
        .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error('fx')); })
        .then(function (j) {
          if (j && typeof j.rate === 'number' && j.rate > 500 && j.rate < 5000) {
            imKrwPerUsd = j.rate;
            if (document.getElementById('tab-table')?.classList.contains('active') && typeof renderTable === 'function') renderTable();
          }
        })
        .catch(function () { /* keep imKrwPerUsd */ })
        .finally(function () { if (tid != null) clearTimeout(tid); });
    }
    function fmtMcapKoJo(won) {
      var mcapFmt = (typeof window !== 'undefined' ? window : globalThis).InvestingMapMcapFmt;
      return (mcapFmt && mcapFmt.fmtMcapKoJo)
        ? mcapFmt.fmtMcapKoJo(won)
        : (won == null || won === 0 ? '—' : (Math.round(Number(won) / 1e10) * 1e10 / 1e12).toFixed(2) + '조원');
    }
    function fmtMcapUsdBillion(won) {
      if (won == null || won === 0) return '\u2014';
      var usd = won / imKrwPerUsd;
      var bil = usd / 1e9;
      return '~$' + bil.toFixed(2) + 'B';
    }
    function fmtMcapTableCell(c) {
      if (c.ticker === 'UNLISTED' || !c.mcapWon) return '\u2014';
      return lang === 'en' ? fmtMcapUsdBillion(c.mcapWon) : fmtMcapKoJo(c.mcapWon);
    }
    function fmtFinRatio(v) {
      if (v == null || !Number.isFinite(v)) return '\u2014';
      return v.toFixed(2);
    }

    function syncThemeToggle() {
      var cur = document.documentElement.getAttribute('data-theme') || 'dark';
      var btn = document.getElementById('theme-toggle');
      if (!btn) return;
      btn.textContent = cur === 'light' ? '\uD83C\uDF19' : '\u2600\uFE0F';
      var en = (typeof lang !== 'undefined' && lang === 'en');
      btn.title = cur === 'light' ? (en ? 'Dark mode' : '\uB2E4\uD06C \uBAA8\uB4DC') : (en ? 'Light mode' : '\uB77C\uC774\uD2B8 \uBAA8\uB4DC');
    }

    function toggleTheme() {
      var cur = document.documentElement.getAttribute('data-theme') || 'dark';
      var next = cur === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      try { localStorage.setItem('im_theme', next); } catch (e) { }
      syncThemeToggle();
      if (typeof svgEl !== 'undefined' && svgEl) {
        svgEl.selectAll('*').remove();
        svgEl = null;
      }
    }

    function toggleLang() {
      lang = lang === 'ko' ? 'en' : 'ko';
      try {
        const u = new URL(window.location.href);
        u.searchParams.set('lang', lang);
        history.replaceState(null, '', u.pathname + u.search + u.hash);
      } catch (e) { }
      applyLang();
    }

    function applyLang() {
      buildBioFilters();
      document.getElementById('bio-filters').hidden = document.getElementById('tab-netmap').classList.contains('active');
      const t = T[lang];
      document.documentElement.setAttribute('lang', lang === 'en' ? 'en' : 'ko');
      try { localStorage.setItem('im_lang', lang); } catch (e) { }
      document.title = t.title;
      if (window.InvestingMapSeo) InvestingMapSeo.sync({ title: t.title, description: t.subtitle });
      if (window.InvestingMapGeoFooter) InvestingMapGeoFooter.apply(lang);
      if (window.InvestingMapEditorial) InvestingMapEditorial.render(lang);
      if (window.InvestingMapSectorNav) InvestingMapSectorNav.render(document.body.getAttribute('data-sector') || '', lang);
      document.getElementById('hdr-title').textContent = t.title;
      document.getElementById('hdr-subtitle').textContent = t.subtitle;
      document.getElementById('badge-total').innerHTML = t.badgeTotal.replace(/<span>\d+<\/span>/, '<span>' + koreanCompanies.length + '</span>');
      document.getElementById('badge-market').innerHTML = t.badgeMarket.replace(/(KOSPI|KOSDAQ) <span>\d+<\/span>/g,
        (_, market) => market + ' <span>' + koreanCompanies.filter(c => c.market === market).length + '</span>');
      var edToggleText = document.getElementById('map-editorial-toggle-text');
      var edToggleBtn = document.getElementById('map-editorial-toggle');
      if (edToggleText && edToggleBtn) {
        var edOpen = edToggleBtn.getAttribute('aria-expanded') === 'true';
        edToggleText.textContent = edOpen
          ? (t.editorialToggleHide || (lang === 'en' ? 'Hide notes' : '섹터 설명 접기'))
          : (t.editorialToggleShow || (lang === 'en' ? 'About this map' : '섹터 설명 보기'));
      }

            document.getElementById('tab-btn-heatmap').innerHTML = t.tabHeatmap || (lang === 'en' ? '🔥 Sector heatmap' : '🔥 섹터 히트맵');
      var momentumBtn = document.getElementById('tab-btn-momentum');
      var candlesBtn = document.getElementById('tab-btn-volatility-candles');
      if (candlesBtn) candlesBtn.textContent = lang === 'en' ? '🕯️ Volatility candles' : '🕯️ 변동성 캔들';
      if (momentumBtn) momentumBtn.innerHTML = t.tabMomentum || (lang === 'en' ? '📊 Momentum matrix' : '📊 모멘텀 매트릭스');
      document.getElementById('tab-btn-supply-matrix').textContent = lang === 'en' ? '📊 Supply matrix' : '📊 수급 매트릭스';
      var momentumHint = document.getElementById('momentum-hint');
      if (momentumHint) momentumHint.textContent = t.momentumHint || (lang === 'en' ? 'RS × 52W position · size = daily turnover · color = 1-day return' : 'RS × 주가 위치 · 크기 = 당일 거래대금 · 색 = 당일 등락률');
      var volatilityBtn = document.getElementById('tab-btn-volatility');
      if (volatilityBtn) volatilityBtn.innerHTML = t.tabVolatility || (lang === 'en' ? '📉 Volatility Distribution' : '📉 변동성 분포');
      var volatilityHint = document.getElementById('volatility-hint');
      if (volatilityHint) volatilityHint.textContent = t.volatilityHint || (lang === 'en' ? 'Color = 20D %b (darker = higher) · gray = all listings · vertical lines = market ATR 25/50/75%' : '색=20일 %b(진할수록 높음) · 회색=전체 종목 · 세로선=전체 변동성 25/50/75%');
      var perfCalBtn = document.getElementById('tab-btn-perfcalendar');
      if (perfCalBtn) perfCalBtn.innerHTML = t.tabPerfCalendar || (lang === 'en' ? '📅 Performance Calendar' : '📅 퍼포먼스 캘린더');
      var perfCalHint = document.getElementById('perfcalendar-hint');
      if (perfCalHint) perfCalHint.textContent = t.perfCalendarSubtitle || (lang === 'en' ? 'YTD vs prior year-end=100' : '전년말 종가=100 기준 연중 수익률');
      var valuationBtn = document.getElementById('tab-btn-valuation');
      if (valuationBtn) valuationBtn.innerHTML = t.tabValuation || (lang === 'en' ? '⚖️ Valuation' : '⚖️ 밸류에이션 비교');
      var netmapBtn = document.getElementById('tab-btn-netmap');
      if (netmapBtn) netmapBtn.innerHTML = t.tabNetmap || (lang === 'en' ? '🕸️ Network map' : '🕸️ 네트워크맵');
      var netmapSum = document.querySelector('#tab-netmap .netmap-panel-summary');
      if (netmapSum) netmapSum.textContent = t.netmapPanelFilters || (lang === 'en' ? 'Filters & legend' : '필터·범례');
      var valuationHint = document.getElementById('valuation-hint');
      if (valuationHint) valuationHint.textContent = t.valuationLegend || '';
      document.getElementById('tab-btn-table').innerHTML = t.tabTable;
      var hmHint = document.getElementById('heatmap-hint');
      if (hmHint && t.heatmapHint) hmHint.textContent = t.heatmapHint;
      document.querySelector('.lang-toggle .flag').textContent = t.langFlag;
      document.getElementById('lang-toggle-text').textContent = t.langText;
      document.getElementById('fl-chain-label').textContent = t.flChain;
      document.getElementById('fl-market-label').textContent = t.flMarket;
      document.getElementById('search-input').placeholder = t.searchPlaceholder;
      document.getElementById('result-label').innerHTML = t.resultLabel + '<span id="show-count"></span>' + t.resultUnit;
      document.getElementById('th-name').textContent = t.thName;
      document.getElementById('th-ticker').textContent = t.thTicker;
      var thSpark = document.getElementById('th-spark');
      if (thSpark) thSpark.textContent = t.thSpark || (lang === 'en' ? 'Chart' : '차트');
      var thLast = document.getElementById('th-last');
      var thChg1d = document.getElementById('th-chg1d');
      var thRet20d = document.getElementById('th-ret20d');
      var thRet50d = document.getElementById('th-ret50d');
      var thRet120d = document.getElementById('th-ret120d');
      var thRet200d = document.getElementById('th-ret200d');
      if (thLast) thLast.textContent = t.thLast;
      if (thChg1d) thChg1d.textContent = t.thChg1d || (lang === 'en' ? '1D' : '1일');
      if (thRet20d) thRet20d.textContent = t.thRet20d || (lang === 'en' ? '20D' : '20일');
      if (thRet50d) thRet50d.textContent = t.thRet50d || (lang === 'en' ? '50D' : '50일');
      if (thRet120d) thRet120d.textContent = t.thRet120d || (lang === 'en' ? '120D' : '120일');
      if (thRet200d) thRet200d.textContent = t.thRet200d || (lang === 'en' ? '200D' : '200일');
      var th52hi = document.getElementById('th-52hi');
      if (th52hi) th52hi.textContent = t.th52High;
      var th52lo = document.getElementById('th-52lo');
      if (th52lo) th52lo.textContent = t.th52Lo;
      var thpos = document.getElementById('th-position');
      var thrs = document.getElementById('th-rs');
      if (thpos) thpos.textContent = (window.InvestingMapLiveQuotes && InvestingMapLiveQuotes.positionHeaderLabel) ? InvestingMapLiveQuotes.positionHeaderLabel(lang, t) : (t.thPosition || (lang === 'en' ? '52W Range' : '주가 위치'));
      if (thrs) thrs.textContent = (window.InvestingMapLiveQuotes && InvestingMapLiveQuotes.rsHeaderLabel) ? InvestingMapLiveQuotes.rsHeaderLabel(lang, t) : (t.thRs || 'RS');
      document.getElementById('th-market').textContent = t.thMarket;
      const thM = document.getElementById('th-mcap');
      if (thM) thM.textContent = t.thMcap;
      const thPer = document.getElementById('th-per');
      if (thPer) thPer.textContent = t.thPer;
      const thPbr = document.getElementById('th-pbr');
      if (thPbr) thPbr.textContent = t.thPbr;
      document.getElementById('th-chain').textContent = t.thChain;
      document.getElementById('th-semtype').textContent = t.thSemType;
      document.getElementById('th-products').textContent = t.thProducts;
      document.getElementById('th-partners').textContent = t.thPartners;
      document.getElementById('table-note').textContent = t.note;
      if(document.getElementById('sb-korean'))document.getElementById('sb-korean').textContent= t.sbKorean;
      if(document.getElementById('sb-global'))document.getElementById('sb-global').textContent= t.sbGlobal;
      if(document.getElementById('sb-size'))document.getElementById('sb-size').textContent= t.sbSize;
      if(document.getElementById('sb-how'))document.getElementById('sb-how').textContent= t.sbHow;
      if(document.getElementById('sb-size-desc'))document.getElementById('sb-size-desc').innerHTML= t.sizeDesc;
      if(document.getElementById('sb-how-desc'))document.getElementById('sb-how-desc').innerHTML= t.howDesc;
      syncThemeToggle();
      updateQuotesAsofDisplay();
      if (window.InvestingMapMobileUx) { InvestingMapMobileUx.syncAll(); if (InvestingMapMobileUx.notifyLangApplied) InvestingMapMobileUx.notifyLangApplied(); }
      if (window.InvestingMapCandleModal && InvestingMapCandleModal.applyLang) InvestingMapCandleModal.applyLang();
      if (window.InvestingMapDesktopSidebar) InvestingMapDesktopSidebar.render(lang);
      if (window.InvestingMapGlobalBottomNav) InvestingMapGlobalBottomNav.render(lang);
      buildChainChips();
      buildMarketChips();
      buildSidebarLegend();
      renderTable();
      if (document.getElementById('tab-heatmap')?.classList.contains('active')) renderHeatmap(); if (document.getElementById('tab-momentum')?.classList.contains('active')) renderMomentum(); if (document.getElementById('tab-supply-matrix')?.classList.contains('active')) renderSupplyMatrix(); if (document.getElementById('tab-volatility-candles')?.classList.contains('active')) renderVolatilityCandles(); if (document.getElementById('tab-volatility')?.classList.contains('active')) renderVolatility(); if (document.getElementById('tab-perfcalendar')?.classList.contains('active')) renderPerfCalendar(); if (document.getElementById('tab-valuation')?.classList.contains('active')) renderValuation(); if (document.getElementById('tab-netmap')?.classList.contains('active')) { __imNetmapPainted = false; renderNetmap(true); }
      if (svgEl) {
        svgEl.selectAll('.node text')
          .text(d => (lang === 'en' ? (d.labelEn || d.label) : d.label));
      }
    }

    function escAttr(s) {
      return String(s).replace(/\\/g, '\\\\').replace(/'/g, '\\\'');
    }

    function buildChainChips() {
      const t = T[lang];
      const container = document.getElementById('chain-chips');
      const chains = ['all'].concat(SECTOR_ORDER);
      container.innerHTML = chains.map(ch => {
        const label = ch === 'all' ? t.allFilter : ((window.InvestingMapI18n && InvestingMapI18n.chainDisplayLabel) ? InvestingMapI18n.chainDisplayLabel(ch, t) : (t.chainFilter[ch] || ch));
        const isActive = ch === 'all' ? selectedChains.size === 0 : selectedChains.has(ch);
        const color = CHAIN_COLORS[ch];
        const style = isActive ? 'background:' + (color || '#58a6ff') + ';color:#0d1117;border-color:transparent;' : '';
        const ec = escAttr(ch);
        return '<div class="filter-chip' + (isActive ? ' active' : '') + '" style="' + style + '" data-filter-chain="' + ec + '" onclick="setChainFilter(\'' + ec + '\',this)">' + label + '</div>';
      }).join('');
    }

    function buildMarketChips() {
      const t = T[lang];
      const container = document.getElementById('market-chips');
      const markets = ['all', 'KOSPI', 'KOSDAQ', '비상장'];
      container.innerHTML = markets.map(m => {
        const label = m === 'all' ? t.allFilter : ((window.InvestingMapI18n && InvestingMapI18n.marketChipLabel(m, t, lang)) || m);
        const isActive = currentMarket === m;
        const style = isActive ? 'background:#58a6ff;color:#0d1117;border-color:transparent;' : '';
        const em = escAttr(m);
        return '<div class="filter-chip' + (isActive ? ' active' : '') + '" style="' + style + '" data-filter-market="' + em + '" onclick="setMarketFilter(\'' + em + '\',this)">' + label + '</div>';
      }).join('');
    }

    function buildSidebarLegend() { if (!document.getElementById('sb-chain-legend')) return; /* sb-chain-legend guard */
      const t = T[lang];
      const chainContainer = document.getElementById('sb-chain-legend');
      const chains = SECTOR_ORDER;
      chainContainer.innerHTML = chains.map(ch =>
        '<div class="legend-item" onclick="toggleChainHighlight(\'' + escAttr(ch) + '\')">' +
        '<div class="legend-dot" style="background:' + (CHAIN_COLORS[ch] || '#888') + '"></div>' +
        ((window.InvestingMapI18n && InvestingMapI18n.chainDisplayLabel) ? InvestingMapI18n.chainDisplayLabel(ch, t) : (t.chainLabel[ch] || ch)) +
        '</div>'
      ).join('');
      const regionContainer = document.getElementById('sb-region-legend');
      const regions = ['us', 'tw', 'cn', 'eu', 'kr', 'jp', 'gb', 'il', 'dk'];
      const regionHtml = regions.map(r =>
        '<div class="legend-item">' +
        '<div class="legend-diamond" style="background:' + REGION_COLORS[r] + '"></div>' +
        t.regionLabel[r] +
        '</div>'
      ).join('');
      regionContainer.innerHTML = regionHtml + '<div style="margin-top:10px;font-size:11px;color:var(--text-muted);line-height:1.7">' + t.peerNetworkDesc + '</div>';
    }

    function getChainStyle(chain) {
      const c = CHAIN_COLORS[chain] || '#888';
      return 'background:' + c + '22;color:' + c + ';border:1px solid ' + c + '55';
    }
    function getPartnerInfo(id) {
      const g = globalCompanies.find(x => x.id === id);
      if (g) return { name: (window.InvestingMapI18n ? InvestingMapI18n.entityName(g, lang) : g.name), region: g.region };
      const k = koreanCompanies.find(x => x.id === id);
      if (k) return { name: (window.InvestingMapI18n ? InvestingMapI18n.entityName(k, lang) : k.name), region: 'kr' };
      return { name: id, region: 'us' };
    }
    function partnerRef(p) {
      if (typeof p === 'string') return { id: p, edgeLabel: '', edgeLabelEn: '', weight: null, kind: 'default' };
      return {
        id: p.id,
        edgeLabel: (p.edgeLabel || '').trim(),
        edgeLabelEn: (p.edgeLabelEn || '').trim(),
        weight: (p.weight != null && Number.isFinite(p.weight)) ? p.weight : null,
        kind: p.kind || 'default'
      };
    }
    function companyLinksTo(c, gid) {
      return (c.partners || []).some(p => partnerRef(p).id === gid);
    }

    function companyChains(c) {
      return [c.chain].concat(c.extraChains || []);
    }
    function chainMatches(c, filter) {
      if (filter === 'all') return true;
      return companyChains(c).includes(filter);
    }

    function renderTable() {
      syncSortHeader();
      const t = T[lang];
      let data = bioCompanies().filter(c => {
        if (window.InvestingMapLiveQuotes && InvestingMapLiveQuotes.shouldHideFromTable && InvestingMapLiveQuotes.shouldHideFromTable(c)) return false;
        if (selectedChains.size > 0 && ![...selectedChains].some(ch => chainMatches(c, ch))) return false;
        if (currentMarket !== 'all' && c.market !== currentMarket) return false;
        if (searchTerm) {
          const s = searchTerm.toLowerCase();
          const q = searchTerm;
          if (!c.name.includes(q) && !c.nameEn.toLowerCase().includes(s) && !c.ticker.includes(q)
            && !companyChains(c).some(ch => ch.includes(q)) && !(c.semType || '').includes(q) && !(c.semTypeEn || '').toLowerCase().includes(s)
            && !c.bioTags.flat().some(tag => tag.slice(0,2).some(label => label.toLowerCase().includes(s))) && !(c.products || '').includes(q)) return false;
        }
        return true;
      });
      if (sortKey) {
        data.sort(function (a, b) {
          if (sortKey === 'mcapWon' || sortKey === 'per' || sortKey === 'pbr' || sortKey === 'quoteLast' || sortKey === 'chg1dPct' || sortKey === 'ret20dPct' || sortKey === 'ret50dPct' || sortKey === 'ret120dPct' || sortKey === 'ret200dPct' || sortKey === 'quoteHi52' || sortKey === 'quoteLo52' || sortKey === 'quotePosition' || sortKey === 'rs') {
            var av = a[sortKey];
            var bv = b[sortKey];
            var na = av == null || !Number.isFinite(av);
            var nb = bv == null || !Number.isFinite(bv);
            if (na && nb) return 0;
            if (na) return 1;
            if (nb) return -1;
            if (+av < +bv) return -sortDir;
            if (+av > +bv) return sortDir;
            return 0;
          }
          var av2 = a[sortKey] || '';
          var bv2 = b[sortKey] || '';
          if (av2 < bv2) return -sortDir;
          if (av2 > bv2) return sortDir;
          return 0;
        });
      }
      const countEl = document.getElementById('show-count');
      if (countEl) countEl.textContent = data.length;
      const chainLabel = (ch) => (window.InvestingMapI18n && InvestingMapI18n.chainDisplayLabel) ? InvestingMapI18n.chainDisplayLabel(ch, t) : (t.chainFilter[ch] || t.chainLabel[ch] || ch);
      const semTypeField = t.fieldSemType;
      const productsField = t.fieldProducts;
      const tbody = document.getElementById('table-body');
      tbody.innerHTML = data.map(c => {
        const partnerHtml = (c.partners || []).slice(0, 6).map(p => {
          const pr = partnerRef(p);
          const info = getPartnerInfo(pr.id);
          return '<span class="partner-tag ' + info.region + '">' + info.name + '</span>';
        }).join('') + ((c.partners || []).length > 6 ? '<span class="partner-tag">+' + ((c.partners || []).length - 6) + '</span>' : '');
        const displayName = lang === 'en' ? (c.nameEn || c.name) : (c.name || c.nameEn);
        const subNameRaw = lang === 'en' ? (c.name || '') : (c.nameEn || '');
        const subNameHtml = subNameRaw && subNameRaw !== displayName ? '<div class="company-name-sub">' + subNameRaw + '</div>' : '';
        const I18n = window.InvestingMapI18n;
        const semTypeDisplay = I18n ? I18n.field(c, 'semType', 'semTypeEn', lang) : (c[semTypeField] || c.semType || '\u2014');
        const productsDisplay = I18n ? I18n.field(c, 'products', 'productsEn', lang) : (c[productsField] || c.products || '\u2014');
        const chainDisplay = companyChains(c).map(ch =>
          '<span class="chain-tag" style="' + getChainStyle(ch) + '">' + chainLabel(ch) + '</span>'
        ).join(' ');
        const qr = (window.InvestingMapLiveQuotes && (InvestingMapLiveQuotes.formatQuotesRow(c, lang) || InvestingMapLiveQuotes.emptyQuotesRow())) || { last: '\u2014', hi: '\u2014', lo: '\u2014', position: '\u2014' };
        const mcapCell = fmtMcapTableCell(c);
        const mktClass = I18n ? I18n.marketCssClass(c.market) : (c.market === '비상장' ? 'unlisted' : c.market.toLowerCase());
        const mktLabel = I18n ? I18n.marketLabel(c.market, lang) : c.market;
        return '<tr data-ticker="' + c.ticker + '">' +
          '<td>' + ((window.InvestingMapCrossSector && InvestingMapCrossSector.nameCellHtml(c, displayName, subNameHtml, lang)) || ('<div class="company-name">' + displayName + '</div>' + subNameHtml)) + '</td>' +
          '<td><span class="ticker">' + c.ticker + '</span></td>' +
          '<td class="spark-cell">' + (qr.spark || '\u2014') + '</td>' +
          '<td class="quote-cell">' + qr.last + '</td>' +
          '<td class="quote-cell ret-cell">' + (qr.chg1d || '\u2014') + '</td>' +
          '<td class="quote-cell ret-cell">' + (qr.ret20d || '\u2014') + '</td>' +
          '<td class="quote-cell ret-cell">' + (qr.ret50d || '\u2014') + '</td>' +
          '<td class="quote-cell ret-cell">' + (qr.ret120d || '\u2014') + '</td>' +
          '<td class="quote-cell ret-cell">' + (qr.ret200d || '\u2014') + '</td>' +
          '<td class="quote-cell">' + qr.hi + '</td>' +
          '<td class="quote-cell">' + qr.lo + '</td>' +
          '<td class="quote-cell">' + ((qr && (qr.position != null ? qr.position : qr.yoy)) || '\u2014') + '</td>' +
          '<td class="quote-cell">' + (qr.rs || '\u2014') + '</td>' +
          '<td class="mcap-cell">' + mcapCell + '</td>' +
          '<td class="fin-cell">' + fmtFinRatio(c.per) + '</td>' +
          '<td class="fin-cell">' + fmtFinRatio(c.pbr) + '</td>' +
          '<td><span class="market-badge ' + mktClass + '">' + mktLabel + '</span></td>' +
          '<td>' + chainDisplay + '</td>' +
          '<td style="font-size:12px;color:var(--text-muted)">' + (c.bioTags.flat().length ? c.bioTags.flat().map(bioLabel).join(' · ') : semTypeDisplay) + '</td>' +
          '<td class="products-cell">' + productsDisplay + '</td>' +
          '<td><div class="partners-list">' + partnerHtml + '</div></td>' +
          '</tr>';
      }).join('');
      if (window.InvestingMapMobileTable) InvestingMapMobileTable.sync(document.getElementById('main-table'));
    }

    function setChainFilter(chain, el) {
      if (chain === 'all') {
        selectedChains.clear();
      } else {
        if (selectedChains.has(chain)) {
          selectedChains.delete(chain);
        } else {
          selectedChains.add(chain);
        }
      }
      buildChainChips();
      renderTable();
    }
    function setMarketFilter(m, el) {
      currentMarket = m;
      buildMarketChips();
      renderTable();
    }
    function setSearch(v) { searchTerm = v; renderTable(); }

    function syncSortHeader() {
      document.querySelectorAll('thead th').forEach(th => th.className = '');
      if (!sortKey) return;
      const keyMap = { name: 0, ticker: 1, quoteLast: 3, chg1dPct: 4, ret20dPct: 5, ret50dPct: 6, ret120dPct: 7, ret200dPct: 8, quoteHi52: 9, quoteLo52: 10, quotePosition: 11, rs: 12, mcapWon: 13, per: 14, pbr: 15, market: 16, chain: 17 };
      const idx = keyMap[sortKey];
      if (idx !== undefined) {
        const ths = document.querySelectorAll('thead th');
        if (ths[idx]) ths[idx].className = sortDir === 1 ? 'sort-asc' : 'sort-desc';
      }
    }

    function sortTable(key) {
      if (sortKey === key) sortDir *= -1; else { sortKey = key; sortDir = 1; }
      document.querySelectorAll('thead th').forEach(th => th.className = '');
      const keyMap = { name: 0, ticker: 1, quoteLast: 3, chg1dPct: 4, ret20dPct: 5, ret50dPct: 6, ret120dPct: 7, ret200dPct: 8, quoteHi52: 9, quoteLo52: 10, quotePosition: 11, rs: 12, mcapWon: 13, per: 14, pbr: 15, market: 16, chain: 17 };
      const idx = keyMap[key];
      if (idx !== undefined) {
        const ths = document.querySelectorAll('thead th');
        if (ths[idx]) ths[idx].className = sortDir === 1 ? 'sort-asc' : 'sort-desc';
      }
      renderTable();
    }

    

    let svgEl = null;

    function renderHeatmap() {
      if (!window.InvestingMapHeatmap) return;
      var el = document.getElementById('heatmap-root');
      if (!el) return;
      var tHm = T[lang];
      InvestingMapHeatmap.render({
        container: el,
        legend: document.getElementById('heatmap-legend'),
        companies: koreanCompanies,
        chainColors: CHAIN_COLORS,
        lang: lang,
        chainLabel: function (ch) {
          return (window.InvestingMapI18n && InvestingMapI18n.chainDisplayLabel)
            ? InvestingMapI18n.chainDisplayLabel(ch, T[lang])
            : ((tHm.chainFilter && tHm.chainFilter[ch]) || (tHm.chainLabel && tHm.chainLabel[ch]) || ch);
        },
        formatMcap: fmtMcapTableCell,
        onSelect: function (c) {
          if (!window.InvestingMapCandleModal || !c || !c.ticker) return;
          InvestingMapCandleModal.open({
            ticker: c.ticker,
            name: lang === 'en' && c.nameEn ? c.nameEn : (c.name || c.nameKo || c.ticker)
          });
        }
      });
      el.querySelectorAll('.hm-tile').forEach(function (g) {
        if (g.querySelector('.hm-name')) g.setAttribute('data-leaf', '1');
      });
    }

    var __imNetmapPainted = false;
    function renderNetmap(force) {
      if (!window.InvestingMapNetmap) return;
      var el = document.getElementById('netmap-root');
      if (!el) return;
      if (__imNetmapPainted && !force) {
        if (el.querySelector('svg') && typeof InvestingMapNetmap.recolorNodes === 'function') {
          InvestingMapNetmap.recolorNodes();
          return;
        }
        __imNetmapPainted = false;
      }
      var nt = T[lang] || {};
      InvestingMapNetmap.render({
        container: el,
        side: document.getElementById('netmap-side'),
        panel: document.getElementById('netmap-panel'),
        companies: typeof koreanCompanies !== 'undefined' ? koreanCompanies : [],
        lang: lang,
        sectorId: 'bio',
        dataUrl: '../data/netmap/bio.json',
        labels: {
          title: nt.tabNetmap,
          search: nt.netmapSearch,
          scopeAll: nt.netmapScopeAll,
          scopeDomestic: nt.netmapScopeDomestic,
          fit: nt.netmapFit,
          reset: nt.netmapReset,
          loading: nt.netmapLoading,
          failed: nt.netmapFailed,
          noData: nt.netmapNoData,
          source: nt.netmapSource,
          openChart: nt.netmapOpenChart,
          legendRs: nt.netmapLegendRs,
          guideDomestic: nt.netmapGuideDomestic,
          guideGlobal: nt.netmapGuideGlobal,
          footerHint: nt.netmapFooterHint,
          panelFilters: nt.netmapPanelFilters,
          sectionSearch: nt.netmapSectionSearch,
          sectionTypes: nt.netmapSectionTypes,
          sectionScope: nt.netmapSectionScope,
          sectionCountries: nt.netmapSectionCountries,
          sectionGuide: nt.netmapSectionGuide,
          close: nt.netmapClose,
          asOfLabel: nt.netmapAsOf,
          nodesLabel: nt.netmapNodes,
          edgesLabel: nt.netmapEdges,
          types: {
            supply: nt.netmapTypeSupply,
            partner: nt.netmapTypePartner,
            equity: nt.netmapTypeEquity,
            peer: nt.netmapTypePeer,
            distribution: nt.netmapTypeDistribution
          },
          countries: {
            us: nt.netmapCountryUs,
            tw: nt.netmapCountryTw,
            jp: nt.netmapCountryJp,
            cn: nt.netmapCountryCn,
            eu: nt.netmapCountryEu,
            other: nt.netmapCountryOther
          },
          countryNames: {
            us: nt.netmapCountryNameUs,
            tw: nt.netmapCountryNameTw,
            jp: nt.netmapCountryNameJp,
            cn: nt.netmapCountryNameCn,
            eu: nt.netmapCountryNameEu,
            other: nt.netmapCountryNameOther
          }
        }
      });
      __imNetmapPainted = true;
    }

    function renderNetmap() {
      if (!window.InvestingMapNetmap) return;
      var el = document.getElementById('netmap-root');
      if (!el) return;
      var nt = T[lang] || {};
      InvestingMapNetmap.render({
        container: el,
        side: document.getElementById('netmap-side'),
        panel: document.getElementById('netmap-panel'),
        companies: typeof koreanCompanies !== 'undefined' ? koreanCompanies : [],
        lang: lang,
        sectorId: 'bio',
        dataUrl: '../data/netmap/bio.json',
        labels: {
          title: nt.tabNetmap,
          search: nt.netmapSearch,
          scopeAll: nt.netmapScopeAll,
          scopeDomestic: nt.netmapScopeDomestic,
          fit: nt.netmapFit,
          reset: nt.netmapReset,
          loading: nt.netmapLoading,
          failed: nt.netmapFailed,
          noData: nt.netmapNoData,
          source: nt.netmapSource,
          openChart: nt.netmapOpenChart,
          legendRs: nt.netmapLegendRs,
          guideDomestic: nt.netmapGuideDomestic,
          guideGlobal: nt.netmapGuideGlobal,
          footerHint: nt.netmapFooterHint,
          panelFilters: nt.netmapPanelFilters,
          sectionSearch: nt.netmapSectionSearch,
          sectionTypes: nt.netmapSectionTypes,
          sectionScope: nt.netmapSectionScope,
          sectionCountries: nt.netmapSectionCountries,
          sectionGuide: nt.netmapSectionGuide,
          close: nt.netmapClose,
          asOfLabel: nt.netmapAsOf,
          nodesLabel: nt.netmapNodes,
          edgesLabel: nt.netmapEdges,
          types: {
            supply: nt.netmapTypeSupply,
            partner: nt.netmapTypePartner,
            equity: nt.netmapTypeEquity,
            peer: nt.netmapTypePeer,
            distribution: nt.netmapTypeDistribution
          },
          countries: {
            us: nt.netmapCountryUs,
            tw: nt.netmapCountryTw,
            jp: nt.netmapCountryJp,
            cn: nt.netmapCountryCn,
            eu: nt.netmapCountryEu,
            other: nt.netmapCountryOther
          },
          countryNames: {
            us: nt.netmapCountryNameUs,
            tw: nt.netmapCountryNameTw,
            jp: nt.netmapCountryNameJp,
            cn: nt.netmapCountryNameCn,
            eu: nt.netmapCountryNameEu,
            other: nt.netmapCountryNameOther
          }
        }
      });
    }

    function renderValuation() {
      if (!window.InvestingMapValuation) return;
      var el = document.getElementById('valuation-root');
      if (!el) return;
      var vt = T[lang] || {};
      InvestingMapValuation.render({
        container: el,
        legend: document.getElementById('valuation-legend'),
        companies: bioCompanies(),
        lang: lang,
        labels: {
          title: vt.tabValuation,
          metricPerTtm: vt.valuationMetricPer,
          metricPerFy: vt.valuationMetricPerFy,
          metricPbr: vt.valuationMetricPbr,
          metricDvd: vt.valuationMetricDvd,
          sortChain: vt.valuationSortChain,
          sortMedian: vt.valuationSortMedian,
          loading: vt.valuationLoading,
          failed: vt.valuationFailed,
          noData: vt.valuationNoData,
          legend: vt.valuationLegend,
          legendPer: vt.valuationLegendPer
        },
        onSelect: function (c) {
          if (!window.InvestingMapCandleModal || !c || !c.ticker) return;
          InvestingMapCandleModal.open({
            ticker: c.ticker,
            name: lang === 'en' && c.nameEn ? c.nameEn : (c.name || c.nameKo || c.ticker)
          });
        }
      });
    }

    function renderPerfCalendar() {
      if (!window.InvestingMapPerfCalendar) return;
      var el = document.getElementById('perfcalendar-root');
      if (!el) return;
      var pt = T[lang] || {};
      var sid = (document.body && document.body.getAttribute('data-sector')) || '';
      InvestingMapPerfCalendar.render({
        container: el,
        companies: bioCompanies(),
        legend: document.getElementById('perfcalendar-legend'),
        sectorId: sid,
        lang: lang,
        labels: {
          title: pt.perfCalendarTitle,
          subtitle: pt.perfCalendarSubtitle,
          sectorAvg: pt.perfCalendarSectorAvg,
          kospi: pt.perfCalendarKospi,
          kosdaq: pt.perfCalendarKosdaq,
          loading: pt.perfCalendarLoading,
          failed: pt.perfCalendarFailed,
          noData: pt.perfCalendarNoData,
          legend: pt.perfCalendarLegend,
          base: pt.perfCalendarBase,
          change: pt.perfCalendarChange,
          openChart: pt.perfCalendarOpenChart,
          yearTabs: pt.perfCalendarYearTabs
        },
        onSelect: function (c) {
          if (!window.InvestingMapCandleModal || !c || !c.ticker) return;
          InvestingMapCandleModal.open({
            ticker: c.ticker,
            name: lang === 'en' && c.nameEn ? c.nameEn : (c.name || c.nameKo || c.ticker)
          });
        }
      });
    }

    function renderVolatility() {
      if (!window.InvestingMapVolatility) return;
      var el = document.getElementById('volatility-root');
      if (!el) return;
      var vt = T[lang] || {};
      InvestingMapVolatility.render({
        container: el,
        legend: document.getElementById('volatility-legend'),
        companies: bioCompanies(),
        lang: lang,
        labels: {
          title: vt.volatilityTitle,
          xAxis: vt.volatilityAxisAtr,
          yAxis: vt.volatilityAxisMcap,
          atr: vt.volatilityAtr,
          mcap: vt.volatilityMcap,
          pctB: vt.volatilityPctB,
          noData: vt.volatilityNoData,
          legend: vt.volatilityLegend
        },
        onSelect: function (c) {
          if (!window.InvestingMapCandleModal || !c || !c.ticker) return;
          InvestingMapCandleModal.open({
            ticker: c.ticker,
            name: lang === 'en' && c.nameEn ? c.nameEn : (c.name || c.nameKo || c.ticker)
          });
        }
      });
    }

    function renderSupplyMatrix() {
      if (!window.InvestingMapSupplyMatrix) return;
      InvestingMapSupplyMatrix.render({
        container: document.getElementById('supply-matrix-root'),
        companies: bioCompanies(),
        lang: lang,
        onSelect: function (company) {
          if (!window.InvestingMapCandleModal) return;
          InvestingMapCandleModal.open({
            ticker: company.ticker,
            name: (lang === 'en' && company.nameEn) || company.name || company.nameKo || company.ticker
          });
        }
      });
    }

    function renderMomentum() {
      if (!window.InvestingMapMomentum) return;
      var el = document.getElementById('momentum-root');
      if (!el) return;
      var mt = T[lang] || {};
      InvestingMapMomentum.render({
        container: el,
        indices: (window.InvestingMapLiveQuotes && InvestingMapLiveQuotes.getMomentumIndices)
          ? InvestingMapLiveQuotes.getMomentumIndices()
          : undefined,
        legend: document.getElementById('momentum-legend'),
        companies: bioCompanies(),
        lang: lang,
        labels: {
          xAxis: mt.momentumAxisRs,
          yAxis: mt.momentumAxisPosition,
          leader: mt.momentumLeader,
          pullback: mt.momentumPullback,
          emerging: mt.momentumEmerging,
          lagging: mt.momentumLagging,
          turnover: mt.momentumTurnover,
          change: mt.momentumChange,
          position: mt.momentumPosition,
          noData: mt.momentumNoData,
          legend: mt.momentumLegend
        },
        onSelect: function (c) {
          if (!window.InvestingMapCandleModal || !c || !c.ticker) return;
          InvestingMapCandleModal.open({
            ticker: c.ticker,
            name: lang === 'en' && c.nameEn ? c.nameEn : (c.name || c.nameKo || c.ticker)
          });
        }
      });
    }
    function renderVolatilityCandles() {
      if (!window.InvestingMapVolatilityCandles) return;
      InvestingMapVolatilityCandles.render({
        companies: bioCompanies(),
        lang: lang,
        onSelect: function (c) {
          if (!window.InvestingMapCandleModal || !c || !c.ticker) return;
          InvestingMapCandleModal.open({ ticker: c.ticker, name: lang === 'en' && c.nameEn ? c.nameEn : (c.name || c.nameKo || c.ticker) });
        }
      });
    }


    function switchTab(tab, btn) {
      document.getElementById('bio-filters').hidden = tab === 'netmap';
      document.body.classList.toggle('im-tab-table', tab === 'table');
      document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      document.getElementById('tab-' + tab).classList.add('active');
      if (btn) btn.classList.add('active');
      if (tab === 'heatmap') setTimeout(renderHeatmap, 40);
      if (tab === 'momentum') setTimeout(renderMomentum, 40);
      if (tab === 'supply-matrix') setTimeout(renderSupplyMatrix, 40);
      if (tab === 'volatility-candles') setTimeout(renderVolatilityCandles, 40);
      if (tab === 'volatility') setTimeout(renderVolatility, 40);
      if (tab === 'perfcalendar') setTimeout(renderPerfCalendar, 40);
      if (tab === 'valuation') setTimeout(renderValuation, 40);
      if (tab === 'netmap') setTimeout(renderNetmap, 40);
      
      
      if (window.InvestingMapTabState) InvestingMapTabState.onTabChange(tab);
    }

          if (window.InvestingMapTabState) InvestingMapTabState.applyInitialTab(switchTab);
      document.body.classList.toggle('im-tab-table', document.getElementById('tab-table')?.classList.contains('active'));
      if (document.getElementById('tab-heatmap')?.classList.contains('active')) setTimeout(renderHeatmap, 80);
      if (document.getElementById('tab-momentum')?.classList.contains('active')) setTimeout(renderMomentum, 80);
      if (document.getElementById('tab-volatility-candles')?.classList.contains('active')) setTimeout(renderVolatilityCandles, 80);
      if (document.getElementById('tab-volatility')?.classList.contains('active')) setTimeout(renderVolatility, 80);
      if (document.getElementById('tab-perfcalendar')?.classList.contains('active')) setTimeout(renderPerfCalendar, 80);
      if (document.getElementById('tab-valuation')?.classList.contains('active')) setTimeout(renderValuation, 80);
      if (document.getElementById('tab-netmap')?.classList.contains('active')) setTimeout(renderNetmap, 80);
      var imQuoteOpts = {
          getCompanies: function () { return koreanCompanies; },
          renderTable: function () { renderTable(); },
          onQuotesReady: function () {
            if (document.getElementById('tab-supply-matrix')?.classList.contains('active')) renderSupplyMatrix();
            if (window.InvestingMapNetmap && typeof InvestingMapNetmap.recolorNodes === 'function') InvestingMapNetmap.recolorNodes();
            function isActive(id) {
              var el = document.getElementById(id);
              return !!(el && (el.classList.contains('active') || el.offsetParent !== null));
            }
            var tab = null;
            if (isActive('tab-volatility-candles')) tab = 'volatility-candles';
            else if (isActive('tab-momentum')) tab = 'momentum';
            else if (isActive('tab-heatmap')) tab = 'heatmap';
            else if (isActive('tab-volatility')) tab = 'volatility';
            else if (isActive('tab-perfcalendar')) tab = 'perfcalendar';
            else if (window.InvestingMapTabState && typeof InvestingMapTabState.getTab === 'function') {
              tab = InvestingMapTabState.getTab();
            }
            if (tab === 'volatility-candles') renderVolatilityCandles();
            else if (tab === 'momentum' && typeof renderMomentum === 'function') renderMomentum();
            else if (tab === 'heatmap' && typeof renderHeatmap === 'function') renderHeatmap();
            else if (tab === 'volatility' && typeof renderVolatility === 'function') renderVolatility();
            else if (tab === 'perfcalendar' && typeof renderPerfCalendar === 'function') renderPerfCalendar();
          },
          onAsOf: function (iso, meta) {
            imQuotesError = '';
            imQuotesAsOf = iso || '';
            imQuotesRegularSession = meta && meta.regularSession != null ? meta.regularSession : null;
            updateQuotesAsofDisplay();
          },
          onError: function (err) {
            imQuotesError = lang === 'en'
              ? 'Quotes unavailable (check KRX_AUTH_KEY on Cloudflare)'
              : '시세 연결 실패 (Cloudflare KRX OPEN API 인증키·KRX API 승인 확인)';
            imQuotesAsOf = '';
            updateQuotesAsofDisplay();
            renderTable();
            if (document.getElementById('tab-heatmap')?.classList.contains('active')) renderHeatmap(); if (document.getElementById('tab-momentum')?.classList.contains('active')) renderMomentum(); if (document.getElementById('tab-supply-matrix')?.classList.contains('active')) renderSupplyMatrix(); if (document.getElementById('tab-volatility-candles')?.classList.contains('active')) renderVolatilityCandles(); if (document.getElementById('tab-volatility')?.classList.contains('active')) renderVolatility(); if (document.getElementById('tab-perfcalendar')?.classList.contains('active')) renderPerfCalendar(); if (document.getElementById('tab-valuation')?.classList.contains('active')) renderValuation(); if (document.getElementById('tab-netmap')?.classList.contains('active')) { __imNetmapPainted = false; renderNetmap(true); }
          }
        };
      applyLang();
      if (window.InvestingMapLiveQuotes && InvestingMapLiveQuotes.bootMapQuotes) {
        Promise.resolve(InvestingMapLiveQuotes.bootMapQuotes(imQuoteOpts)).catch(function () {});
      } else if (window.InvestingMapLiveQuotes && InvestingMapLiveQuotes.start) {
        InvestingMapLiveQuotes.start(imQuoteOpts);
      }
    loadFx();
