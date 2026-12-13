(function () {
  'use strict';

  const { el, sanitizeUrl, sanitizeImageUrl } = window.TEUM_DOM;

  const RECRUIT_LABELS = {
    open: { text: '모집 중', cls: 'is-open' },
    always: { text: '상시 모집', cls: 'is-always' },
    closed: { text: '모집 마감', cls: 'is-closed' },
    preparing: { text: '소개 준비 중', cls: 'is-preparing' }
  };

  const BANNER_STYLE_LABELS = {
    mesh: '메시 그라데이션',
    solid: '단색 컬러',
    glass: '프로스트 글래스',
    image: '커버 이미지 (URL)'
  };

  const BLOCK_META = {
    text: { label: '자유 소개', icon: '📝', defaultBlock: () => ({ type: 'text', heading: '동아리 소개', body: '', quote: '' }) },
    links: { label: '링크 허브', icon: '🔗', defaultBlock: () => ({ type: 'links', heading: '바로가기 · 지원 링크', items: [{ label: '지원 폼 / 인스타그램', url: '', desc: '' }] }) },
    gallery: { label: '사진 갤러리', icon: '🖼️', defaultBlock: () => ({ type: 'gallery', heading: '활동 갤러리', items: [{ url: '', caption: '' }] }) },
    events: { label: '일정 · 공지', icon: '📅', defaultBlock: () => ({ type: 'events', heading: '주요 일정', items: [{ date: '', title: '', note: '' }] }) },
    showcase: { label: '쇼케이스 · 메뉴', icon: '✨', defaultBlock: () => ({ type: 'showcase', heading: '대표 활동 / 라인업', items: [{ title: '', badge: '', desc: '' }] }) },
    faq: { label: 'Q&A', icon: '💬', defaultBlock: () => ({ type: 'faq', heading: '자주 묻는 질문', items: [{ q: '', a: '' }] }) }
  };

  const COLOR_SWATCHES = ['#007AFF', '#10B981', '#F59E0B', '#8B5CF6', '#EC4899', '#EF4444', '#0EA5E9', '#475569'];

  function validHex(hex, fallback) {
    const raw = String(hex || '').trim();
    return /^#[0-9a-fA-F]{6}$/.test(raw) ? raw : (fallback || '#007AFF');
  }

  function createClubImageUploadBtn(clubId, opts, onUploaded) {
    const cfg = opts || {};
    const btn = el('button', {
      type: 'button',
      className: 'planner-mini-btn',
      onClick: () => fileInput.click()
    }, '사진 업로드');
    const fileInput = el('input', {
      type: 'file',
      accept: 'image/jpeg,image/png,image/webp,image/gif',
      style: { display: 'none' },
      onChange: async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        if (!window.TEUM_SYNC || typeof window.TEUM_SYNC.uploadFile !== 'function') return;
        const prev = btn.textContent;
        btn.disabled = true;
        btn.textContent = '업로드 중...';
        if (typeof cfg.onStatus === 'function') cfg.onStatus('이미지 업로드 중...');
        const res = await window.TEUM_SYNC.uploadFile(file, {
          scope: 'club',
          clubId,
          kind: 'image',
          maxWidth: cfg.maxWidth || 1080
        });
        fileInput.value = '';
        btn.disabled = false;
        btn.textContent = prev;
        if (!res || !res.ok) {
          if (typeof cfg.onStatus === 'function') cfg.onStatus((res && res.error) || '사진 업로드에 실패했습니다.');
          return;
        }
        if (typeof cfg.onStatus === 'function') cfg.onStatus('사진을 업로드했습니다.');
        if (typeof onUploaded === 'function') onUploaded(res.file.ref, res.file);
      }
    });
    return el('span', { style: { display: 'inline-flex', alignItems: 'center', flexShrink: 0 } }, fileInput, btn);
  }

  function mergeClubs(baseList, overridesMap) {
    const base = Array.isArray(baseList) ? baseList : [];
    const overrides = overridesMap && typeof overridesMap === 'object' ? overridesMap : {};
    return base.map((item) => {
      const ov = overrides[item.id];
      if (!ov || typeof ov !== 'object') {
        return {
          ...item,
          accentColor: validHex(item.accentColor, '#007AFF'),
          stats: Array.isArray(item.stats) ? item.stats : [],
          blocks: Array.isArray(item.blocks) ? item.blocks : [],
          tags: Array.isArray(item.tags) ? item.tags : []
        };
      }
      const merged = {
        ...item,
        ...ov,
        id: item.id,
        category: item.category,
        subCategory: item.subCategory,
        name: ov.name ? String(ov.name) : item.name,
        tagline: ov.tagline !== undefined ? String(ov.tagline) : (item.tagline || ''),
        accentColor: validHex(ov.accentColor || item.accentColor, '#007AFF'),
        bannerStyle: BANNER_STYLE_LABELS[ov.bannerStyle] ? ov.bannerStyle : (item.bannerStyle || 'mesh'),
        bannerImageUrl: String(ov.bannerImageUrl || ''),
        logoEmoji: ov.logoEmoji !== undefined ? String(ov.logoEmoji) : (item.logoEmoji || ''),
        logoImageUrl: String(ov.logoImageUrl || ''),
        recruitStatus: RECRUIT_LABELS[ov.recruitStatus] ? ov.recruitStatus : (item.recruitStatus || 'preparing'),
        recruitNote: String(ov.recruitNote || ''),
        schedule: String(ov.schedule || ''),
        tags: Array.isArray(ov.tags) && ov.tags.length ? ov.tags : (Array.isArray(item.tags) ? item.tags : []),
        stats: Array.isArray(ov.stats) ? ov.stats : [],
        blocks: Array.isArray(ov.blocks) ? ov.blocks : [],
        isCustomized: true
      };
      return merged;
    });
  }

  function makeLogoNode(club, className) {
    const safeLogoImg = sanitizeImageUrl(club.logoImageUrl || '');
    const wrap = el('div', {
      className: className || 'club-logo-badge',
      style: { '--club-accent': validHex(club.accentColor, '#007AFF') }
    });
    if (safeLogoImg) {
      const img = el('img', {
        alt: `${club.name} 로고`,
        loading: 'lazy',
        onError: () => {
          img.remove();
          wrap.textContent = club.logoEmoji || String(club.name || '동').slice(0, 1);
        }
      });
      if (window.TEUM_SYNC && typeof window.TEUM_SYNC.bindImageRef === 'function') {
        window.TEUM_SYNC.bindImageRef(img, safeLogoImg, () => {
          img.remove();
          wrap.textContent = club.logoEmoji || String(club.name || '동').slice(0, 1);
        });
      } else {
        img.src = safeLogoImg;
      }
      wrap.appendChild(img);
    } else {
      wrap.textContent = club.logoEmoji || String(club.name || '동').slice(0, 1);
    }
    return wrap;
  }

  function hasSearchMatch(club, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return true;
    const tokens = q.split(/\s+/).filter(Boolean);
    const blockText = (Array.isArray(club.blocks) ? club.blocks : [])
      .map((b) => JSON.stringify(b || {}))
      .join(' ');
    const hay = [
      club.name,
      club.category,
      club.subCategory,
      club.tagline,
      club.schedule,
      club.recruitNote,
      (club.tags || []).join(' '),
      blockText
    ].join(' ').toLowerCase();
    return tokens.every((t) => hay.includes(t));
  }

  function renderBlockView(block, club, ctx) {
    if (!block || typeof block !== 'object') return null;
    const type = String(block.type || '');
    const heading = String(block.heading || '').trim();

    if (type === 'text') {
      const body = String(block.body || '').trim();
      const quote = String(block.quote || '').trim();
      if (!heading && !body && !quote) return null;
      return el('section', { className: 'club-block-card' },
        heading ? el('h3', { className: 'club-block-heading' }, heading) : null,
        body ? el('p', { className: 'club-block-body' }, body) : null,
        quote ? el('blockquote', { className: 'club-block-quote' }, quote) : null
      );
    }

    if (type === 'links') {
      const items = (Array.isArray(block.items) ? block.items : [])
        .map((it) => ({
          label: String(it?.label || '').trim(),
          url: sanitizeUrl(it?.url || ''),
          desc: String(it?.desc || '').trim()
        }))
        .filter((it) => it.label && it.url);
      if (items.length === 0) return null;
      return el('section', { className: 'club-block-card' },
        heading ? el('h3', { className: 'club-block-heading' }, heading) : null,
        el('div', { className: 'club-links-stack' },
          ...items.map((it) =>
            el('a', {
              className: 'club-link-btn',
              href: it.url,
              target: '_blank',
              rel: 'noopener noreferrer'
            },
              el('div', { className: 'club-link-text' },
                el('strong', null, it.label),
                it.desc ? el('span', null, it.desc) : null
              ),
              el('span', { className: 'club-link-arrow', 'aria-hidden': 'true' }, '↗')
            )
          )
        )
      );
    }

    if (type === 'gallery') {
      const items = (Array.isArray(block.items) ? block.items : [])
        .map((it) => ({
          url: sanitizeImageUrl(it?.url || ''),
          caption: String(it?.caption || '').trim()
        }))
        .filter((it) => it.url);
      if (items.length === 0) return null;
      return el('section', { className: 'club-block-card' },
        heading ? el('h3', { className: 'club-block-heading' }, heading) : null,
        el('div', { className: 'club-gallery-grid' },
          ...items.map((it) => {
            const fig = el('figure', { className: 'club-gallery-item' });
            const img = el('img', {
              alt: it.caption || `${club.name} 활동 사진`,
              loading: 'lazy',
              onError: () => {
                img.remove();
                fig.prepend(el('div', { className: 'club-gallery-fallback' }, '이미지를 불러올 수 없습니다'));
              }
            });
            if (window.TEUM_SYNC && typeof window.TEUM_SYNC.bindImageRef === 'function') {
              window.TEUM_SYNC.bindImageRef(img, it.url, () => {
                img.remove();
                fig.prepend(el('div', { className: 'club-gallery-fallback' }, '이미지를 불러올 수 없습니다'));
              });
            } else {
              img.src = it.url;
            }
            fig.appendChild(img);
            if (it.caption) fig.appendChild(el('figcaption', null, it.caption));
            return fig;
          })
        )
      );
    }

    if (type === 'events') {
      const items = (Array.isArray(block.items) ? block.items : [])
        .filter((it) => it && (it.title || it.date));
      if (items.length === 0) return null;
      return el('section', { className: 'club-block-card' },
        heading ? el('h3', { className: 'club-block-heading' }, heading) : null,
        el('div', { className: 'club-events-list' },
          ...items.map((ev) => {
            const title = String(ev.title || '').trim() || '동아리 일정';
            const date = String(ev.date || '').trim();
            const note = String(ev.note || '').trim();
            const addBtn = typeof ctx.addClubEventToSchedule === 'function'
              ? el('button', {
                  type: 'button',
                  className: 'planner-mini-btn',
                  onClick: () => ctx.addClubEventToSchedule(club, { title, date, note })
                }, '+ 내 일정')
              : null;
            return el('div', { className: 'club-event-row' },
              el('div', { className: 'club-event-meta' },
                date ? el('span', { className: 'club-event-date' }, date) : null,
                el('strong', { className: 'club-event-title' }, title),
                note ? el('span', { className: 'club-event-note' }, note) : null
              ),
              addBtn
            );
          })
        )
      );
    }

    if (type === 'showcase') {
      const items = (Array.isArray(block.items) ? block.items : [])
        .filter((it) => it && (it.title || it.desc));
      if (items.length === 0) return null;
      return el('section', { className: 'club-block-card' },
        heading ? el('h3', { className: 'club-block-heading' }, heading) : null,
        el('div', { className: 'club-showcase-grid' },
          ...items.map((it) =>
            el('div', { className: 'club-showcase-item' },
              el('div', { className: 'club-showcase-top' },
                el('strong', null, String(it.title || '').trim()),
                it.badge ? el('span', { className: 'badge-pill' }, String(it.badge).trim()) : null
              ),
              it.desc ? el('p', null, String(it.desc).trim()) : null
            )
          )
        )
      );
    }

    if (type === 'faq') {
      const items = (Array.isArray(block.items) ? block.items : [])
        .filter((it) => it && it.q && it.a);
      if (items.length === 0) return null;
      return el('section', { className: 'club-block-card' },
        heading ? el('h3', { className: 'club-block-heading' }, heading) : null,
        el('div', { className: 'club-faq-list' },
          ...items.map((it) =>
            el('details', { className: 'club-faq-item' },
              el('summary', null, String(it.q).trim()),
              el('p', null, String(it.a).trim())
            )
          )
        )
      );
    }

    return null;
  }

  function openClubDetailDrawer(club, ctx, options) {
    const opts = options || {};
    const accent = validHex(club.accentColor, '#007AFF');
    const recruitInfo = RECRUIT_LABELS[club.recruitStatus] || RECRUIT_LABELS.preparing;
    const bannerStyle = BANNER_STYLE_LABELS[club.bannerStyle] ? club.bannerStyle : 'mesh';
    const bannerImg = bannerStyle === 'image' ? sanitizeImageUrl(club.bannerImageUrl || '') : '';

    const wrap = el('div', {
      className: 'club-detail-wrap',
      style: { '--club-accent': accent }
    });

    if (opts.previewDraft) {
      wrap.appendChild(
        el('div', { className: 'club-preview-bar' },
          el('span', null, '미리보기 중 (아직 저장되지 않음)'),
          el('button', {
            type: 'button',
            className: 'planner-mini-btn is-primary',
            onClick: () => {
              if (typeof opts.onBackToEdit === 'function') opts.onBackToEdit();
            }
          }, '← 편집으로 돌아가기')
        )
      );
    }

    const heroEl = el('div', {
      className: `club-hero is-style-${bannerStyle}`
    },
      el('div', { className: 'club-hero-top' },
        makeLogoNode(club, 'club-hero-logo'),
        el('div', { className: 'club-hero-badges' },
          el('span', { className: 'club-cat-pill' }, `${club.category} · ${club.subCategory}`),
          el('span', { className: `club-recruit-pill ${recruitInfo.cls}` }, recruitInfo.text)
        )
      ),
      el('h3', { className: 'club-hero-name' }, club.name || '동아리'),
      club.tagline ? el('p', { className: 'club-hero-tagline' }, club.tagline) : null,
      Array.isArray(club.tags) && club.tags.length > 0
        ? el('div', { className: 'club-tags-row' }, ...club.tags.map((t) => el('span', { className: 'tag-chip' }, `#${t}`)))
        : null
    );
    if (bannerImg) {
      const gradPrefix = 'linear-gradient(180deg, rgba(15, 23, 42, 0.25), rgba(15, 23, 42, 0.72))';
      if (window.TEUM_SYNC && typeof window.TEUM_SYNC.bindBackgroundRef === 'function') {
        window.TEUM_SYNC.bindBackgroundRef(heroEl, bannerImg, gradPrefix);
      } else {
        heroEl.style.backgroundImage = `${gradPrefix}, url("${bannerImg}")`;
      }
    }

    wrap.appendChild(heroEl);

    const qrWrap = el('div', { className: 'club-qr-panel', hidden: true });
    const qrSvgBox = el('div', { className: 'club-qr-svg' });
    const shareUrl = window.TEUM_SYNC && typeof window.TEUM_SYNC.getClubShareUrl === 'function'
      ? window.TEUM_SYNC.getClubShareUrl(club.id)
      : `${window.location.origin}${window.location.pathname}?club=${encodeURIComponent(club.id)}`;
    qrWrap.append(
      qrSvgBox,
      el('p', { className: 'club-qr-url' }, shareUrl)
    );

    const copyBtn = el('button', {
      type: 'button',
      className: 'planner-mini-btn',
      onClick: async () => {
        try {
          await navigator.clipboard.writeText(shareUrl);
          if (typeof ctx.showToast === 'function') ctx.showToast('동아리 페이지 링크를 복사했습니다.');
        } catch (e) {
          if (typeof ctx.showToast === 'function') ctx.showToast(shareUrl);
        }
      }
    }, '🔗 링크 복사');

    const qrBtn = el('button', {
      type: 'button',
      className: 'planner-mini-btn',
      onClick: () => {
        const willShow = qrWrap.hidden;
        qrWrap.hidden = !willShow;
        if (willShow && window.TEUM_SYNC && typeof window.TEUM_SYNC.renderQrSvg === 'function') {
          window.TEUM_SYNC.renderQrSvg(qrSvgBox, shareUrl);
        }
      }
    }, 'QR 공유');

    const canEdit = typeof ctx.canEditClub === 'function' && ctx.canEditClub(club.id);
    const editBtn = !opts.previewDraft
      ? el('button', {
          type: 'button',
          className: `planner-mini-btn ${canEdit ? 'is-primary' : ''}`.trim(),
          onClick: () => openClubEditorDrawer(club, ctx)
        }, canEdit ? '✏️ 내 동아리 꾸미기' : '🔐 동아리 대표 편집')
      : null;

    let hideArmed = false;
    let hideTimer = null;
    const hideBtn = (ctx.isAdmin && !opts.previewDraft && typeof ctx.deleteClub === 'function')
      ? el('button', {
          type: 'button',
          className: 'planner-mini-btn',
          onClick: async () => {
            if (!hideArmed) {
              hideArmed = true;
              hideBtn.textContent = '정말 숨길까요? (확인)';
              hideTimer = setTimeout(() => {
                hideArmed = false;
                hideBtn.textContent = '폐부·숨김';
              }, 4000);
              return;
            }
            if (hideTimer) clearTimeout(hideTimer);
            hideBtn.disabled = true;
            const res = await ctx.deleteClub(club.id);
            hideBtn.disabled = false;
            if (!res || !res.ok) {
              hideArmed = false;
              hideBtn.textContent = '폐부·숨김';
              if (typeof ctx.showToast === 'function') ctx.showToast((res && res.error) || '숨김 처리에 실패했습니다.');
            }
          }
        }, '폐부·숨김')
      : null;

    wrap.appendChild(el('div', { className: 'club-detail-actions' }, copyBtn, qrBtn, editBtn, hideBtn));
    wrap.appendChild(qrWrap);

    if (Array.isArray(club.stats) && club.stats.length > 0) {
      wrap.appendChild(
        el('div', { className: 'club-stats-grid' },
          ...club.stats.slice(0, 4).map((st) =>
            el('div', { className: 'club-stat-tile' },
              el('span', { className: 'club-stat-label' }, String(st.label || '')),
              el('strong', { className: 'club-stat-value' }, String(st.value || ''))
            )
          )
        )
      );
    }

    if (club.schedule || club.recruitNote) {
      wrap.appendChild(
        el('div', { className: 'club-info-strip' },
          club.schedule ? el('div', { className: 'club-info-item' }, el('span', null, '활동 시간·장소'), el('strong', null, club.schedule)) : null,
          club.recruitNote ? el('div', { className: 'club-info-item' }, el('span', null, '모집 안내'), el('strong', null, club.recruitNote)) : null
        )
      );
    }

    const renderedBlocks = (Array.isArray(club.blocks) ? club.blocks : [])
      .map((blk) => renderBlockView(blk, club, ctx))
      .filter(Boolean);

    if (renderedBlocks.length > 0) {
      renderedBlocks.forEach((node) => wrap.appendChild(node));
    } else {
      wrap.appendChild(
        el('div', { className: 'club-empty-canvas' },
          el('p', { className: 'club-empty-title' }, '아직 동아리가 페이지를 자유롭게 꾸미기 전이에요.'),
          el('p', { className: 'club-empty-sub' }, '동아리 대표가 편집 코드를 입력하면 소개 · 링크 · 갤러리 · 메뉴판/셋리스트 · Q&A를 원하는 대로 조립할 수 있습니다.'),
          !opts.previewDraft
            ? el('button', {
                type: 'button',
                className: 'planner-mini-btn is-primary',
                onClick: () => openClubEditorDrawer(club, ctx)
              }, '우리 동아리 페이지 첫 개설하기')
            : null
        )
      );
    }

    ctx.openFullSheet(`서전고 동아리 · ${club.category}`, club.name, wrap);
  }

  function buildAuthGate(club, ctx) {
    const gate = el('div', { className: 'club-auth-gate' });
    const codeInput = el('input', {
      type: 'password',
      className: 'search-input',
      placeholder: '동아리 전용 편집 코드 입력 (6자 이상)',
      autocomplete: 'current-password'
    });
    const statusMsg = el('p', { className: 'club-auth-msg' }, '');

    const form = el('form', {
      className: 'club-auth-form',
      onSubmit: async (e) => {
        e.preventDefault();
        if (!window.TEUM_SYNC || typeof window.TEUM_SYNC.activateClub !== 'function') {
          statusMsg.textContent = '동기화 모듈을 불러오지 못했습니다.';
          return;
        }
        statusMsg.textContent = '편집 권한 확인 중...';
        const res = await window.TEUM_SYNC.activateClub(club.id, codeInput.value);
        if (!res || !res.ok) {
          statusMsg.textContent = (res && res.error) || '코드가 일치하지 않습니다.';
          return;
        }
        if (typeof ctx.showToast === 'function') ctx.showToast(`${club.name} 편집 권한이 열렸습니다.`);
        openClubEditorDrawer(club, ctx);
      }
    },
      el('h3', { className: 'club-block-heading' }, `${club.name} 대표 인증`),
      el('p', { className: 'card-subtitle' }, '발급받은 동아리 전용 편집 코드를 입력하면 이 동아리 페이지만 직접 꾸미고 실시간 반영할 수 있습니다. (별도 이메일 입력 없음)'),
      codeInput,
      statusMsg,
      el('div', { className: 'club-auth-actions' },
        el('button', {
          type: 'button',
          className: 'planner-mini-btn',
          onClick: () => openClubDetailDrawer(club, ctx)
        }, '← 소개로 돌아가기'),
        el('button', { type: 'submit', className: 'planner-mini-btn is-primary' }, '편집 모드 열기')
      )
    );

    gate.appendChild(form);
    return gate;
  }

  function makeFieldRow(labelText, inputEl) {
    return el('label', { className: 'planner-field-label' },
      el('span', null, labelText),
      inputEl
    );
  }

  function openClubEditorDrawer(club, ctx, draftOverride) {
    const canEdit = typeof ctx.canEditClub === 'function' && ctx.canEditClub(club.id);
    if (!canEdit) {
      ctx.openFullSheet(`동아리 편집 인증 · ${club.category}`, club.name, buildAuthGate(club, ctx));
      return;
    }

    const baseDraft = draftOverride ? draftOverride : club;
    const draft = JSON.parse(JSON.stringify({
      id: club.id,
      name: baseDraft.name || club.name,
      category: club.category,
      subCategory: club.subCategory,
      tagline: baseDraft.tagline || '',
      accentColor: validHex(baseDraft.accentColor, '#007AFF'),
      bannerStyle: baseDraft.bannerStyle || 'mesh',
      bannerImageUrl: baseDraft.bannerImageUrl || '',
      logoEmoji: baseDraft.logoEmoji || '',
      logoImageUrl: baseDraft.logoImageUrl || '',
      recruitStatus: baseDraft.recruitStatus || 'preparing',
      recruitNote: baseDraft.recruitNote || '',
      schedule: baseDraft.schedule || '',
      tags: Array.isArray(baseDraft.tags) ? baseDraft.tags : [],
      stats: Array.isArray(baseDraft.stats) ? baseDraft.stats : [],
      blocks: Array.isArray(baseDraft.blocks) ? baseDraft.blocks : []
    }));

    const root = el('div', { className: 'club-builder-wrap' });
    const statusText = el('p', { className: 'club-builder-status' }, '');

    // 1. Branding & Meta section
    const colorInput = el('input', {
      type: 'color',
      className: 'club-color-picker',
      value: draft.accentColor,
      onInput: (e) => {
        draft.accentColor = validHex(e.target.value, '#007AFF');
        hexCodeLabel.textContent = draft.accentColor;
      }
    });
    const hexCodeLabel = el('span', { className: 'club-hex-code' }, draft.accentColor);
    const swatchRow = el('div', { className: 'club-swatch-row' },
      colorInput,
      hexCodeLabel,
      ...COLOR_SWATCHES.map((sw) =>
        el('button', {
          type: 'button',
          className: 'club-swatch-btn',
          style: { backgroundColor: sw },
          'aria-label': `테마 컬러 ${sw}`,
          onClick: () => {
            draft.accentColor = sw;
            colorInput.value = sw;
            hexCodeLabel.textContent = sw;
          }
        })
      )
    );

    const bannerSelect = el('select', {
      className: 'filter-select',
      onChange: (e) => {
        draft.bannerStyle = e.target.value;
        bannerUrlRow.hidden = draft.bannerStyle !== 'image';
      }
    }, Object.entries(BANNER_STYLE_LABELS).map(([k, lbl]) =>
      el('option', { value: k, selected: draft.bannerStyle === k }, lbl)
    ));

    const bannerUrlInput = el('input', {
      type: 'url',
      className: 'search-input',
      placeholder: 'https://... 또는 오른쪽 사진 업로드',
      value: draft.bannerImageUrl,
      onInput: (e) => { draft.bannerImageUrl = e.target.value; }
    });
    const bannerUploadBtn = createClubImageUploadBtn(club.id, {
      maxWidth: 1200,
      onStatus: (msg) => { statusText.textContent = msg; }
    }, (ref) => {
      draft.bannerImageUrl = ref;
      bannerUrlInput.value = ref;
    });
    const bannerUrlRow = makeFieldRow('커버 이미지 (URL 또는 업로드)', el('div', { className: 'club-upload-row' }, bannerUrlInput, bannerUploadBtn));
    bannerUrlRow.hidden = draft.bannerStyle !== 'image';

    const logoUrlInput = el('input', {
      type: 'url',
      className: 'search-input',
      value: draft.logoImageUrl,
      placeholder: 'https://... 또는 업로드',
      onInput: (e) => { draft.logoImageUrl = e.target.value; }
    });
    const logoUploadBtn = createClubImageUploadBtn(club.id, {
      maxWidth: 320,
      onStatus: (msg) => { statusText.textContent = msg; }
    }, (ref) => {
      draft.logoImageUrl = ref;
      logoUrlInput.value = ref;
    });

    const recruitSelect = el('select', {
      className: 'filter-select',
      onChange: (e) => { draft.recruitStatus = e.target.value; }
    }, Object.entries(RECRUIT_LABELS).map(([k, meta]) =>
      el('option', { value: k, selected: draft.recruitStatus === k }, meta.text)
    ));

    const brandingSection = el('section', { className: 'club-builder-section' },
      el('h3', { className: 'club-block-heading' }, '1. 브랜딩 · 기본 정보'),
      el('div', { className: 'planner-field-label' }, el('span', null, '동아리 대표 컬러'), swatchRow),
      el('div', { className: 'club-two-col' },
        makeFieldRow('배너 스타일', bannerSelect),
        makeFieldRow('모집 상태', recruitSelect)
      ),
      bannerUrlRow,
      el('div', { className: 'club-two-col' },
        makeFieldRow('아이콘 이모지', el('input', {
          type: 'text',
          className: 'search-input',
          maxLength: 8,
          value: draft.logoEmoji,
          placeholder: '예: 🎸',
          onInput: (e) => { draft.logoEmoji = e.target.value; }
        })),
        makeFieldRow('로고 이미지 (URL 또는 업로드)', el('div', { className: 'club-upload-row' }, logoUrlInput, logoUploadBtn))
      ),
      makeFieldRow('동아리 한 줄 슬로건 (최대 100자)', el('input', {
        type: 'text',
        className: 'search-input',
        maxLength: 100,
        value: draft.tagline,
        placeholder: '예: 점심시간과 돌실제를 음악으로 채우는 서전고 밴드부',
        onInput: (e) => { draft.tagline = e.target.value; }
      })),
      el('div', { className: 'club-two-col' },
        makeFieldRow('활동 요일 · 장소', el('input', {
          type: 'text',
          className: 'search-input',
          maxLength: 100,
          value: draft.schedule,
          placeholder: '예: 매주 수요일 창체 · 음악실',
          onInput: (e) => { draft.schedule = e.target.value; }
        })),
        makeFieldRow('모집 안내 한 줄', el('input', {
          type: 'text',
          className: 'search-input',
          maxLength: 200,
          value: draft.recruitNote,
          placeholder: '예: 신입 부원 3월 15일까지 상시 면접',
          onInput: (e) => { draft.recruitNote = e.target.value; }
        }))
      ),
      makeFieldRow('검색 태그 (쉼표로 구분, 최대 8개)', el('input', {
        type: 'text',
        className: 'search-input',
        value: (draft.tags || []).join(', '),
        placeholder: '예: 밴드, 공연, 합주, 신입환영',
        onInput: (e) => {
          draft.tags = e.target.value.split(',').map((s) => s.trim().slice(0, 24)).filter(Boolean).slice(0, 8);
        }
      }))
    );

    // 2. Stats section
    const statsListEl = el('div', { className: 'club-builder-list' });
    function renderStatsEditor() {
      statsListEl.replaceChildren(
        ...(draft.stats || []).map((st, idx) =>
          el('div', { className: 'club-builder-item-row' },
            el('input', {
              type: 'text',
              className: 'search-input',
              placeholder: '항목 (예: 부원 수)',
              maxLength: 24,
              value: st.label || '',
              onInput: (e) => { st.label = e.target.value; }
            }),
            el('input', {
              type: 'text',
              className: 'search-input',
              placeholder: '값 (예: 18명)',
              maxLength: 24,
              value: st.value || '',
              onInput: (e) => { st.value = e.target.value; }
            }),
            el('button', {
              type: 'button',
              className: 'planner-mini-btn',
              'aria-label': '스탯 삭제',
              onClick: () => {
                draft.stats.splice(idx, 1);
                renderStatsEditor();
              }
            }, '✕')
          )
        )
      );
    }
    renderStatsEditor();

    const statsSection = el('section', { className: 'club-builder-section' },
      el('div', { className: 'club-builder-head' },
        el('h3', { className: 'club-block-heading' }, '2. 대표 숫자 카드 (최대 4개)'),
        el('button', {
          type: 'button',
          className: 'planner-mini-btn',
          onClick: () => {
            if (draft.stats.length >= 4) return;
            draft.stats.push({ label: '', value: '' });
            renderStatsEditor();
          }
        }, '+ 숫자 추가')
      ),
      statsListEl
    );

    // 3. Free Page Blocks Builder
    const blocksListEl = el('div', { className: 'club-builder-blocks' });

    function renderBlocksEditor() {
      if (!draft.blocks.length) {
        blocksListEl.replaceChildren(el('p', { className: 'card-subtitle' }, '아래 버튼을 눌러 원하는 블록(소개 · 링크 · 갤러리 · 일정 · 메뉴/쇼케이스 · Q&A)을 자유롭게 추가해 보세요.'));
        return;
      }
      blocksListEl.replaceChildren(
        ...draft.blocks.map((blk, bIdx) => {
          const meta = BLOCK_META[blk.type] || { label: blk.type, icon: '📦' };
          const card = el('div', { className: 'club-builder-block-card' });

          card.appendChild(
            el('div', { className: 'club-builder-block-head' },
              el('span', { className: 'badge-pill' }, `${meta.icon} ${meta.label}`),
              el('div', { className: 'club-builder-block-tools' },
                el('button', {
                  type: 'button',
                  className: 'planner-mini-btn',
                  disabled: bIdx === 0,
                  onClick: () => {
                    if (bIdx === 0) return;
                    const [moved] = draft.blocks.splice(bIdx, 1);
                    draft.blocks.splice(bIdx - 1, 0, moved);
                    renderBlocksEditor();
                  }
                }, '↑'),
                el('button', {
                  type: 'button',
                  className: 'planner-mini-btn',
                  disabled: bIdx === draft.blocks.length - 1,
                  onClick: () => {
                    if (bIdx >= draft.blocks.length - 1) return;
                    const [moved] = draft.blocks.splice(bIdx, 1);
                    draft.blocks.splice(bIdx + 1, 0, moved);
                    renderBlocksEditor();
                  }
                }, '↓'),
                el('button', {
                  type: 'button',
                  className: 'planner-mini-btn',
                  onClick: () => {
                    draft.blocks.splice(bIdx, 1);
                    renderBlocksEditor();
                  }
                }, '삭제')
              )
            )
          );

          card.appendChild(
            el('input', {
              type: 'text',
              className: 'search-input',
              placeholder: '블록 제목',
              maxLength: 40,
              value: blk.heading || '',
              onInput: (e) => { blk.heading = e.target.value; }
            })
          );

          if (blk.type === 'text') {
            card.append(
              el('textarea', {
                className: 'search-input club-textarea',
                placeholder: '동아리의 분위기, 주요 활동, 신입생에게 하고 싶은 말을 자유롭게 적어주세요.',
                maxLength: 1200,
                value: blk.body || '',
                onInput: (e) => { blk.body = e.target.value; }
              }),
              el('input', {
                type: 'text',
                className: 'search-input',
                placeholder: '강조 인용구 (선택)',
                maxLength: 140,
                value: blk.quote || '',
                onInput: (e) => { blk.quote = e.target.value; }
              })
            );
          } else {
            if (!Array.isArray(blk.items)) blk.items = [];
            const subList = el('div', { className: 'club-builder-sublist' });
            const renderSubItems = () => {
              subList.replaceChildren(
                ...blk.items.map((it, sIdx) => {
                  const row = el('div', { className: 'club-builder-subitem' });
                  if (blk.type === 'links') {
                    row.append(
                      el('input', { type: 'text', className: 'search-input', placeholder: '버튼 이름 (예: 인스타그램)', value: it.label || '', onInput: (e) => { it.label = e.target.value; } }),
                      el('input', { type: 'url', className: 'search-input', placeholder: 'https://...', value: it.url || '', onInput: (e) => { it.url = e.target.value; } }),
                      el('input', { type: 'text', className: 'search-input', placeholder: '설명 (선택)', value: it.desc || '', onInput: (e) => { it.desc = e.target.value; } })
                    );
                  } else if (blk.type === 'gallery') {
                    const gUrlInput = el('input', { type: 'url', className: 'search-input', placeholder: 'https://... 이미지 URL 또는 업로드', value: it.url || '', onInput: (e) => { it.url = e.target.value; } });
                    const gUploadBtn = createClubImageUploadBtn(club.id, {
                      maxWidth: 1080,
                      onStatus: (msg) => { statusText.textContent = msg; }
                    }, (ref) => {
                      it.url = ref;
                      gUrlInput.value = ref;
                    });
                    row.append(
                      el('div', { className: 'club-upload-row' }, gUrlInput, gUploadBtn),
                      el('input', { type: 'text', className: 'search-input', placeholder: '사진 설명 (선택)', value: it.caption || '', onInput: (e) => { it.caption = e.target.value; } })
                    );
                  } else if (blk.type === 'events') {
                    row.append(
                      el('input', { type: 'text', className: 'search-input', placeholder: '날짜 (예: 2026-03-18)', value: it.date || '', onInput: (e) => { it.date = e.target.value; } }),
                      el('input', { type: 'text', className: 'search-input', placeholder: '일정 제목 (예: 정기 오디션)', value: it.title || '', onInput: (e) => { it.title = e.target.value; } }),
                      el('input', { type: 'text', className: 'search-input', placeholder: '메모 / 장소', value: it.note || '', onInput: (e) => { it.note = e.target.value; } })
                    );
                  } else if (blk.type === 'showcase') {
                    row.append(
                      el('input', { type: 'text', className: 'search-input', placeholder: '제목 (예: 쌀빵 / 연주곡 / 프로젝트)', value: it.title || '', onInput: (e) => { it.title = e.target.value; } }),
                      el('input', { type: 'text', className: 'search-input', placeholder: '배지 (예: 1,500원 / 대표작)', value: it.badge || '', onInput: (e) => { it.badge = e.target.value; } }),
                      el('input', { type: 'text', className: 'search-input', placeholder: '간단한 설명', value: it.desc || '', onInput: (e) => { it.desc = e.target.value; } })
                    );
                  } else if (blk.type === 'faq') {
                    row.append(
                      el('input', { type: 'text', className: 'search-input', placeholder: '질문 (예: 초보자도 지원 가능한가요?)', value: it.q || '', onInput: (e) => { it.q = e.target.value; } }),
                      el('input', { type: 'text', className: 'search-input', placeholder: '답변', value: it.a || '', onInput: (e) => { it.a = e.target.value; } })
                    );
                  }
                  row.appendChild(
                    el('button', {
                      type: 'button',
                      className: 'planner-mini-btn',
                      onClick: () => {
                        blk.items.splice(sIdx, 1);
                        renderSubItems();
                      }
                    }, '✕')
                  );
                  return row;
                })
              );
            };
            renderSubItems();
            card.append(
              subList,
              el('button', {
                type: 'button',
                className: 'planner-mini-btn',
                onClick: () => {
                  if (blk.items.length >= 12) return;
                  const emptyItem = blk.type === 'links'
                    ? { label: '', url: '', desc: '' }
                    : blk.type === 'gallery'
                      ? { url: '', caption: '' }
                      : blk.type === 'events'
                        ? { date: '', title: '', note: '' }
                        : blk.type === 'showcase'
                          ? { title: '', badge: '', desc: '' }
                          : { q: '', a: '' };
                  blk.items.push(emptyItem);
                  renderSubItems();
                }
              }, '+ 항목 추가')
            );
          }
          return card;
        })
      );
    }
    renderBlocksEditor();

    const addBlockBar = el('div', { className: 'club-add-block-bar' },
      ...Object.entries(BLOCK_META).map(([typeKey, meta]) =>
        el('button', {
          type: 'button',
          className: 'filter-chip',
          onClick: () => {
            if (draft.blocks.length >= 15) {
              statusText.textContent = '블록은 최대 15개까지 추가할 수 있습니다.';
              return;
            }
            draft.blocks.push(meta.defaultBlock());
            renderBlocksEditor();
          }
        }, `+ ${meta.icon} ${meta.label}`)
      )
    );

    const blocksSection = el('section', { className: 'club-builder-section' },
      el('h3', { className: 'club-block-heading' }, '3. 페이지 자유 조립 블록 (최대 15개)'),
      blocksListEl,
      addBlockBar
    );

    const saveBtn = el('button', {
      type: 'button',
      className: 'cta-btn',
      onClick: async () => {
        if (!window.TEUM_SYNC || typeof window.TEUM_SYNC.saveClubProfile !== 'function') {
          statusText.textContent = '클라우드 저장 모듈을 찾을 수 없습니다.';
          return;
        }
        saveBtn.disabled = true;
        statusText.textContent = '저장 및 실시간 반영 중...';
        const res = await window.TEUM_SYNC.saveClubProfile(club.id, draft);
        saveBtn.disabled = false;
        if (!res || !res.ok) {
          statusText.textContent = (res && res.error) || '저장에 실패했습니다.';
          return;
        }
        if (typeof ctx.showToast === 'function') ctx.showToast(`${club.name} 페이지가 실시간 반영되었습니다.`);
        const merged = mergeClubs([club], { [club.id]: res.data })[0];
        openClubDetailDrawer(merged, ctx);
      }
    }, '저장 · 즉시 반영');

    const previewBtn = el('button', {
      type: 'button',
      className: 'planner-mini-btn',
      onClick: () => {
        openClubDetailDrawer(draft, ctx, {
          previewDraft: true,
          onBackToEdit: () => openClubEditorDrawer(club, ctx, draft)
        });
      }
    }, '미리보기');

    const isClubSessionOnly = window.TEUM_SYNC && typeof window.TEUM_SYNC.getActiveClubId === 'function' && window.TEUM_SYNC.getActiveClubId() === club.id;
    const signOutBtn = isClubSessionOnly
      ? el('button', {
          type: 'button',
          className: 'planner-mini-btn',
          onClick: async () => {
            await window.TEUM_SYNC.signOutClub();
            if (typeof ctx.showToast === 'function') ctx.showToast('동아리 편집 권한을 잠갔습니다.');
            openClubDetailDrawer(club, ctx);
          }
        }, '권한 잠금')
      : null;

    root.append(
      brandingSection,
      statsSection,
      blocksSection,
      statusText,
      el('div', { className: 'club-builder-footer' },
        previewBtn,
        signOutBtn,
        saveBtn
      )
    );

    ctx.openFullSheet(`${club.name} · 미니 페이지 빌더`, '동아리 페이지 커스텀', root);
  }

  function openAddClubDrawer(ctx) {
    const draft = {
      name: '',
      id: '',
      category: '학술',
      subCategory: '',
      logoEmoji: '✨',
      accentColor: '#007AFF',
      tagline: ''
    };
    const msgEl = el('p', { className: 'club-builder-status' }, '');
    const catSelect = el('select', {
      className: 'filter-select',
      onChange: (e) => { draft.category = e.target.value; }
    }, ['학술', '미디어', '예체능', '실습·노작'].map((c) => el('option', { value: c }, c)));

    const form = el('form', {
      className: 'club-builder-wrap',
      onSubmit: async (e) => {
        e.preventDefault();
        if (typeof ctx.createClub !== 'function') return;
        msgEl.textContent = '새 동아리 등록 중...';
        const res = await ctx.createClub(draft);
        if (!res || !res.ok) {
          msgEl.textContent = (res && res.error) || '등록에 실패했습니다.';
          return;
        }
        if (typeof ctx.showToast === 'function') ctx.showToast(`${res.club.name} 동아리가 등록되었습니다.`);
        openClubDetailDrawer(res.club, ctx);
      }
    },
      el('section', { className: 'club-builder-section' },
        el('h3', { className: 'club-block-heading' }, '새 동아리 기본 정보'),
        makeFieldRow('동아리 이름 (필수)', el('input', {
          type: 'text',
          className: 'search-input',
          required: true,
          maxLength: 40,
          placeholder: '예: AI 탐구랩',
          onInput: (e) => { draft.name = e.target.value; }
        })),
        makeFieldRow('동아리 ID (영문 소문자·숫자·하이픈)', el('input', {
          type: 'text',
          className: 'search-input',
          required: true,
          maxLength: 40,
          placeholder: '예: ai-lab',
          onInput: (e) => { draft.id = e.target.value; }
        })),
        el('div', { className: 'club-two-col' },
          makeFieldRow('분야', catSelect),
          makeFieldRow('세부 분야', el('input', {
            type: 'text',
            className: 'search-input',
            maxLength: 30,
            placeholder: '예: IT·인공지능',
            onInput: (e) => { draft.subCategory = e.target.value; }
          }))
        ),
        el('div', { className: 'club-two-col' },
          makeFieldRow('아이콘 이모지', el('input', {
            type: 'text',
            className: 'search-input',
            maxLength: 8,
            value: draft.logoEmoji,
            onInput: (e) => { draft.logoEmoji = e.target.value; }
          })),
          makeFieldRow('대표 컬러', el('input', {
            type: 'color',
            className: 'club-color-picker',
            value: draft.accentColor,
            onInput: (e) => { draft.accentColor = e.target.value; }
          }))
        ),
        makeFieldRow('한 줄 소개', el('input', {
          type: 'text',
          className: 'search-input',
          maxLength: 100,
          placeholder: '예: 인공지능과 데이터 프로젝트를 함께 연구합니다',
          onInput: (e) => { draft.tagline = e.target.value; }
        })),
        el('p', { className: 'card-subtitle' }, '저장 즉시 전교생 목록에 반영됩니다. 동아리 대표가 직접 편집 코드를 쓰려면 Firebase Authentication에 club.<ID>@teum.seojeon 계정을 추가해 주세요.')
      ),
      msgEl,
      el('div', { className: 'club-builder-footer' },
        el('button', { type: 'submit', className: 'cta-btn' }, '새 동아리 등록')
      )
    );

    ctx.openFullSheet('관리자 · 동아리 개설', '새 동아리 추가', form);
  }

  function renderClubsView(container, ctx) {
    const clubs = mergeClubs(ctx.baseClubs, ctx.clubOverrides);
    const categories = ['전체', '학술', '미디어', '예체능', '실습·노작'];
    const catCounts = { 전체: clubs.length };
    categories.slice(1).forEach((c) => {
      catCounts[c] = clubs.filter((x) => x.category === c).length;
    });

    const exploreState = ctx.exploreState;
    const countBadge = el('span', { className: 'badge-pill' }, `${clubs.length}개`);
    const addClubBtn = (ctx.isAdmin && typeof ctx.createClub === 'function')
      ? el('button', {
          type: 'button',
          className: 'planner-mini-btn is-primary',
          onClick: () => openAddClubDrawer(ctx)
        }, '+ 새 동아리')
      : null;

    const controls = el('section', { className: 'archive-controls' },
      el('div', { className: 'archive-head-row' },
        el('div', null,
          el('h2', { className: 'section-heading' }, '서전고 공식 동아리'),
          el('p', { className: 'card-subtitle', style: { marginTop: '4px' } }, '각 동아리 대표가 전용 코드로 직접 페이지를 꾸미고 모집 안내를 올릴 수 있습니다.')
        ),
        el('div', { style: { display: 'inline-flex', alignItems: 'center', gap: '8px' } }, addClubBtn, countBadge)
      )
    );

    const searchInput = el('input', {
      type: 'search',
      className: 'search-input',
      placeholder: '동아리명 · 분야 · 키워드 검색 (예: 서쿱가온, SHB, 밴드)...',
      value: exploreState.clubQuery || '',
      onInput: (e) => {
        exploreState.clubQuery = e.target.value;
        updateGrid();
      }
    });

    const recruitChip = el('button', {
      type: 'button',
      className: `filter-chip ${exploreState.clubRecruitOnly ? 'is-active' : ''}`.trim(),
      onClick: () => {
        exploreState.clubRecruitOnly = !exploreState.clubRecruitOnly;
        recruitChip.classList.toggle('is-active', exploreState.clubRecruitOnly);
        updateGrid();
      }
    }, '모집 중만');

    controls.appendChild(el('div', { className: 'search-row' }, searchInput, recruitChip));

    const catRow = el('div', { className: 'chip-scroll-row' });
    function renderCatChips() {
      catRow.replaceChildren(
        ...categories.map((cat) =>
          el('button', {
            type: 'button',
            className: `filter-chip ${exploreState.clubCategory === cat ? 'is-active' : ''}`.trim(),
            onClick: () => {
              exploreState.clubCategory = cat;
              renderCatChips();
              updateGrid();
            }
          }, `${cat} (${catCounts[cat] || 0})`)
        )
      );
    }
    renderCatChips();
    controls.appendChild(catRow);

    const grid = el('div', { className: 'clubs-grid' });

    function updateGrid() {
      const filtered = clubs.filter((c) => {
        if (exploreState.clubCategory !== '전체' && c.category !== exploreState.clubCategory) return false;
        if (exploreState.clubRecruitOnly && c.recruitStatus !== 'open' && c.recruitStatus !== 'always') return false;
        return hasSearchMatch(c, exploreState.clubQuery);
      });

      countBadge.textContent = `${filtered.length}개`;
      if (filtered.length === 0) {
        const emptyMsg = clubs.length === 0
          ? '아직 등록된 동아리가 없습니다. 준비된 동아리부터 순차적으로 등록됩니다.'
          : '조건에 맞는 동아리가 없습니다.';
        grid.replaceChildren(el('div', { className: 'empty-state' }, emptyMsg));
        return;
      }

      grid.replaceChildren(
        ...filtered.map((club) => {
          const recruitInfo = RECRUIT_LABELS[club.recruitStatus] || RECRUIT_LABELS.preparing;
          const accent = validHex(club.accentColor, '#007AFF');
          const hasCustom = Boolean(club.isCustomized && ((club.blocks && club.blocks.length) || (club.stats && club.stats.length)));
          return el('button', {
            type: 'button',
            className: 'club-card',
            style: { '--club-accent': accent },
            onClick: () => openClubDetailDrawer(club, ctx)
          },
            el('div', { className: 'club-card-top' },
              makeLogoNode(club, 'club-logo-badge'),
              el('div', { className: 'club-card-badges' },
                hasCustom ? el('span', { className: 'club-custom-pill' }, '커스텀') : null,
                el('span', { className: `club-recruit-pill ${recruitInfo.cls}` }, recruitInfo.text)
              )
            ),
            el('div', { className: 'club-card-title-row' },
              el('strong', { className: 'club-card-name' }, club.name),
              el('span', { className: 'club-card-subcat' }, club.subCategory)
            ),
            el('p', { className: 'club-card-tagline' }, club.tagline || '동아리 소개가 곧 업데이트됩니다.'),
            Array.isArray(club.tags) && club.tags.length > 0
              ? el('div', { className: 'club-tags-row' },
                  ...club.tags.slice(0, 3).map((t) => el('span', { className: 'tag-chip' }, `#${t}`))
                )
              : null
          );
        })
      );
    }

    container.append(controls, grid);
    updateGrid();
  }

  window.TEUM_CLUBS = {
    mergeClubs,
    renderClubsView,
    openClubDetailDrawer,
    openClubEditorDrawer
  };
})();
