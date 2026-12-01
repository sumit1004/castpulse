import React, { useState, useEffect, useRef } from 'react';
import { templatesApi } from '../api/client';
import OverlayRenderer, { DEFAULT_LAYOUT_GEOMETRY, resolveAssetUrl } from '../components/OverlayRenderer';
import './TemplateBuilder.css';

const MOCK_TEAMS = [
  { id: 1, slot_number: 1, team_name: 'Alpha Squad', team_tag: 'ALPH', kills: 8, total_points: 23, p1_alive: true, p2_alive: true, p3_alive: true, p4_alive: true, is_eliminated: false },
  { id: 2, slot_number: 2, team_name: 'Vanguard', team_tag: 'VGD', kills: 6, total_points: 18, p1_alive: true, p2_alive: true, p3_alive: false, p4_alive: true, is_eliminated: false },
  { id: 3, slot_number: 3, team_name: 'Apex Unit', team_tag: 'APEX', kills: 5, total_points: 15, p1_alive: true, p2_alive: false, p3_alive: false, p4_alive: true, is_eliminated: false },
  { id: 4, slot_number: 4, team_name: 'Titan Five', team_tag: 'TTN', kills: 4, total_points: 12, p1_alive: true, p2_alive: true, p3_alive: true, p4_alive: false, is_eliminated: false },
  { id: 5, slot_number: 5, team_name: 'Nova Esports', team_tag: 'NOVA', kills: 3, total_points: 9, p1_alive: false, p2_alive: true, p3_alive: false, p4_alive: false, is_eliminated: false },
  { id: 6, slot_number: 6, team_name: 'Vortex Gaming', team_tag: 'VTX', kills: 2, total_points: 7, p1_alive: true, p2_alive: false, p3_alive: false, p4_alive: false, is_eliminated: false },
  { id: 7, slot_number: 7, team_name: 'Cobalt Crew', team_tag: 'CBLT', kills: 2, total_points: 6, p1_alive: false, p2_alive: false, p3_alive: false, p4_alive: false, is_eliminated: true },
  { id: 8, slot_number: 8, team_name: 'Horizon X', team_tag: 'HRZ', kills: 1, total_points: 4, p1_alive: false, p2_alive: false, p3_alive: false, p4_alive: false, is_eliminated: true },
];

const PRO_THEMES = [
  {
    id: 'champ-gold',
    name: 'Championship Gold & Purple',
    accentColor: '#ffd000',
    rowBgColor: '#24145c',
    textColor: '#ffffff',
    aliveBarColor: '#ffd000',
    opacity: 0.92,
  },
  {
    id: 'cyber-cyan',
    name: 'Cyber Neon Cyan',
    accentColor: '#00f0ff',
    rowBgColor: '#0c1829',
    textColor: '#ffffff',
    aliveBarColor: '#00f0ff',
    opacity: 0.9,
  },
  {
    id: 'crimson-inferno',
    name: 'Crimson Inferno',
    accentColor: '#ff2a55',
    rowBgColor: '#240b12',
    textColor: '#ffffff',
    aliveBarColor: '#ff4d6d',
    opacity: 0.92,
  },
  {
    id: 'emerald-tactical',
    name: 'Emerald Tactical',
    accentColor: '#00e676',
    rowBgColor: '#0a2118',
    textColor: '#ffffff',
    aliveBarColor: '#00e676',
    opacity: 0.9,
  },
  {
    id: 'stealth-obsidian',
    name: 'Stealth Obsidian',
    accentColor: '#ffffff',
    rowBgColor: '#121318',
    textColor: '#f8fafc',
    aliveBarColor: '#ffd000',
    opacity: 0.94,
  },
];

const NINE_POINTS = [
  { id: 'top-left', label: 'Top-Left', x: 28, y: 24 },
  { id: 'top-center', label: 'Top-Center', x: 960, y: 24 },
  { id: 'top-right', label: 'Top-Right', x: 1892, y: 24 },
  { id: 'middle-left', label: 'Middle-Left', x: 28, y: 540 },
  { id: 'center', label: 'Center', x: 960, y: 540 },
  { id: 'middle-right', label: 'Middle-Right', x: 1892, y: 540 },
  { id: 'bottom-left', label: 'Bottom-Left', x: 28, y: 1052 },
  { id: 'bottom-center', label: 'Bottom-Center', x: 960, y: 1052 },
  { id: 'bottom-right', label: 'Bottom-Right', x: 1892, y: 1052 },
];

const WIDGET_META = [
  { key: 'leaderboard', label: 'Overall Leaderboard' },
  { key: 'telemetryBar', label: 'Top-Right Telemetry' },
  { key: 'top4Box', label: 'Top-4 Final Squads' },
  { key: 'matchRibbon', label: 'Match & Stage Ribbon' },
  { key: 'tournamentPill', label: 'Tournament Header Pill' },
];

const SAFE_LAYOUT_GEOMETRY = {
  autoTop4Mode: true,
  themeColors: {
    accentColor: '#ffd000',
    rowBgColor: '#24145c',
    textColor: '#ffffff',
    aliveBarColor: '#ffd000',
  },
  leaderboard: { visible: true, x: 1892, y: 185, anchor: 'top-right', width: 350, scale: 1.0, rowSize: 'standard' },
  telemetryBar: { visible: true, x: 1892, y: 24, anchor: 'top-right', scale: 1.0 },
  top4Box: { visible: false, x: 960, y: 20, anchor: 'top-center', scale: 1.0 },
  matchRibbon: { visible: true, x: 1892, y: 1052, anchor: 'bottom-right', scale: 1.0 },
  tournamentPill: { visible: true, x: 28, y: 28, anchor: 'top-left', scale: 1.0 },
};

const INITIAL_FORM_STATE = {
  template_name: 'Championship Broadcast HUD',
  game_preset: 'Universal',
  leaderboard_position: 'top-right',
  top4_position: 'top-center',
  sponsor_position: 'top-left',
  org_watermark_position: 'top-left',
  show_rank: true,
  show_logo: true,
  show_alive_dots: true,
  show_kills: true,
  show_total_pts: true,
  max_leaderboard_teams: 16,
  accent_color: '#ffd000',
  bg_opacity: 0.92,
  existing_sponsor_logos: [],
  layout_geometry: JSON.parse(JSON.stringify(SAFE_LAYOUT_GEOMETRY)),
  extra_elements: [],
};

const TemplateBuilder = () => {
  const [templates, setTemplates] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [editingId, setEditingId] = useState(null);

  const [activeTab, setActiveTab] = useState('theme'); // 'theme' | 'layout' | 'graphics'
  const [activeWidget, setActiveWidget] = useState('leaderboard');
  const [selectedCanvasId, setSelectedCanvasId] = useState('leaderboard');
  const [showFineTune, setShowFineTune] = useState(false);
  const [showExtraFineTuneId, setShowExtraFineTuneId] = useState(null);
  const [showSavedModal, setShowSavedModal] = useState(false);
  const [backdropType, setBackdropType] = useState('arena'); // 'arena' | 'sky' | 'grid'

  const [formData, setFormData] = useState(INITIAL_FORM_STATE);
  const [extraImageFiles, setExtraImageFiles] = useState({});
  const extraInputRef = useRef(null);

  useEffect(() => {
    loadTemplates();
  }, []);

  const loadTemplates = async () => {
    try {
      setLoading(true);
      const res = await templatesApi.list();
      setTemplates(res.data?.templates || []);
    } catch (err) {
      console.error('Failed to load templates:', err);
      setMessage({ type: 'error', text: 'Failed to fetch saved templates' });
    } finally {
      setLoading(false);
    }
  };

  const applyThemePreset = (theme) => {
    setFormData((prev) => ({
      ...prev,
      accent_color: theme.accentColor,
      bg_opacity: theme.opacity,
      layout_geometry: {
        ...prev.layout_geometry,
        themeColors: {
          accentColor: theme.accentColor,
          rowBgColor: theme.rowBgColor,
          textColor: theme.textColor,
          aliveBarColor: theme.aliveBarColor,
        },
      },
    }));
  };

  const updateThemeColor = (key, value) => {
    setFormData((prev) => ({
      ...prev,
      accent_color: key === 'accentColor' ? value : prev.accent_color,
      layout_geometry: {
        ...prev.layout_geometry,
        themeColors: {
          ...prev.layout_geometry.themeColors,
          [key]: value,
        },
      },
    }));
  };

  const updateWidgetGeometry = (widgetKey, patch) => {
    setFormData((prev) => ({
      ...prev,
      layout_geometry: {
        ...prev.layout_geometry,
        [widgetKey]: {
          ...prev.layout_geometry[widgetKey],
          ...patch,
        },
      },
    }));
  };

  const snapWidget9Point = (widgetKey, point) => {
    updateWidgetGeometry(widgetKey, {
      x: point.x,
      y: point.y,
      anchor: point.id,
    });
  };

  const handleCanvasDrag = (elementType, elementId, nextX, nextY) => {
    if (elementType === 'widget') {
      updateWidgetGeometry(elementId, { x: nextX, y: nextY });
    } else if (elementType === 'extra') {
      setFormData((prev) => ({
        ...prev,
        extra_elements: prev.extra_elements.map((el) =>
          el.id === elementId ? { ...el, x: nextX, y: nextY } : el
        ),
      }));
    }
  };

  const handleExtraImageUpload = (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    const remaining = 5 - formData.extra_elements.length;
    if (remaining <= 0) {
      setMessage({ type: 'error', text: 'Maximum 5 extra graphics allowed.' });
      return;
    }

    const toAdd = files.slice(0, remaining);
    const newItems = [];
    const newFileMap = { ...extraImageFiles };

    toAdd.forEach((file, idx) => {
      const id = `img_${Date.now()}_${idx}`;
      newFileMap[id] = file;
      newItems.push({
        id,
        label: file.name.replace(/\.[^/.]+$/, '').slice(0, 28) || `Graphic ${formData.extra_elements.length + idx + 1}`,
        url: URL.createObjectURL(file),
        x: 28,
        y: 1052,
        anchor: 'bottom-left',
        width: 180,
        opacity: 1.0,
        pendingUpload: true,
      });
    });

    setExtraImageFiles(newFileMap);
    setFormData((prev) => ({
      ...prev,
      extra_elements: [...prev.extra_elements, ...newItems],
    }));
    e.target.value = '';
  };

  const updateExtraElement = (id, patch) => {
    setFormData((prev) => ({
      ...prev,
      extra_elements: prev.extra_elements.map((el) => (el.id === id ? { ...el, ...patch } : el)),
    }));
  };

  const removeExtraElement = (id) => {
    const target = formData.extra_elements.find((el) => el.id === id);
    if (target?.url && String(target.url).startsWith('blob:')) {
      URL.revokeObjectURL(target.url);
    }
    setFormData((prev) => ({
      ...prev,
      extra_elements: prev.extra_elements.filter((el) => el.id !== id),
    }));
    setExtraImageFiles((prev) => {
      const copy = { ...prev };
      delete copy[id];
      return copy;
    });
  };

  const handleLoadTemplate = (template) => {
    setEditingId(template.id);
    const geom = template.layout_geometry || {};
    setFormData({
      template_name: template.template_name,
      game_preset: template.game_preset || 'Universal',
      leaderboard_position: template.leaderboard_position || 'top-right',
      top4_position: template.top4_position || 'top-center',
      sponsor_position: template.sponsor_position || 'top-left',
      org_watermark_position: template.org_watermark_position || 'top-left',
      show_rank: Boolean(template.show_rank),
      show_logo: Boolean(template.show_logo),
      show_alive_dots: Boolean(template.show_alive_dots),
      show_kills: Boolean(template.show_kills),
      show_total_pts: Boolean(template.show_total_pts),
      max_leaderboard_teams: Number(template.max_leaderboard_teams) || 16,
      accent_color: template.accent_color || '#ffd000',
      bg_opacity: Number(template.bg_opacity) || 0.92,
      existing_sponsor_logos: template.sponsor_logos || [],
      layout_geometry: {
        autoTop4Mode: geom.autoTop4Mode ?? true,
        themeColors: {
          ...DEFAULT_LAYOUT_GEOMETRY.themeColors,
          ...(geom.themeColors || {}),
          accentColor: geom.themeColors?.accentColor || template.accent_color || '#ffd000',
        },
        leaderboard: { ...DEFAULT_LAYOUT_GEOMETRY.leaderboard, ...(geom.leaderboard || {}) },
        telemetryBar: { ...DEFAULT_LAYOUT_GEOMETRY.telemetryBar, ...(geom.telemetryBar || {}) },
        top4Box: { ...DEFAULT_LAYOUT_GEOMETRY.top4Box, ...(geom.top4Box || {}) },
        matchRibbon: { ...DEFAULT_LAYOUT_GEOMETRY.matchRibbon, ...(geom.matchRibbon || {}) },
        tournamentPill: { ...DEFAULT_LAYOUT_GEOMETRY.tournamentPill, ...(geom.tournamentPill || {}) },
      },
      extra_elements: Array.isArray(template.extra_elements) ? template.extra_elements : [],
    });
    setExtraImageFiles({});
    setShowSavedModal(false);
    setMessage({ type: 'success', text: `Loaded "${template.template_name}"` });
    setTimeout(() => setMessage(null), 2500);
  };

  const handleResetForm = () => {
    setEditingId(null);
    setFormData(INITIAL_FORM_STATE);
    setExtraImageFiles({});
    setMessage(null);
  };

  const handleSave = async (e) => {
    e?.preventDefault();
    setSaving(true);
    setMessage(null);

    try {
      const payload = new FormData();
      payload.append('template_name', formData.template_name);
      payload.append('game_preset', formData.game_preset);
      payload.append('leaderboard_position', formData.leaderboard_position);
      payload.append('top4_position', formData.top4_position);
      payload.append('sponsor_position', formData.sponsor_position);
      payload.append('org_watermark_position', formData.org_watermark_position);
      payload.append('show_rank', formData.show_rank);
      payload.append('show_logo', formData.show_logo);
      payload.append('show_alive_dots', formData.show_alive_dots);
      payload.append('show_kills', formData.show_kills);
      payload.append('show_total_pts', formData.show_total_pts);
      payload.append('max_leaderboard_teams', formData.max_leaderboard_teams);
      payload.append('accent_color', formData.layout_geometry.themeColors?.accentColor || formData.accent_color);
      payload.append('bg_opacity', formData.bg_opacity);
      payload.append('existing_sponsor_logos', JSON.stringify(formData.existing_sponsor_logos));
      payload.append('layout_geometry_json', JSON.stringify(formData.layout_geometry));
      payload.append('extra_elements_json', JSON.stringify(formData.extra_elements));

      formData.extra_elements.forEach((el) => {
        if (el.pendingUpload && extraImageFiles[el.id]) {
          payload.append('extra_images', extraImageFiles[el.id]);
        }
      });

      if (editingId) {
        const res = await templatesApi.update(editingId, payload);
        if (res.data?.template) handleLoadTemplate(res.data.template);
        setMessage({ type: 'success', text: 'Template updated!' });
      } else {
        const res = await templatesApi.create(payload);
        if (res.data?.template) setEditingId(res.data.template.id);
        setMessage({ type: 'success', text: 'Template saved!' });
      }

      setExtraImageFiles({});
      await loadTemplates();
      setTimeout(() => setMessage(null), 2500);
    } catch (err) {
      console.error('Save template error:', err);
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to save template' });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteTemplate = async (id, name) => {
    if (!window.confirm(`Delete template "${name}"?`)) return;
    try {
      await templatesApi.delete(id);
      if (editingId === id) handleResetForm();
      setTemplates((prev) => prev.filter((t) => t.id !== id));
    } catch (err) {
      setMessage({ type: 'error', text: err.response?.data?.error || 'Failed to delete template' });
    }
  };

  const themeColors = formData.layout_geometry.themeColors || DEFAULT_LAYOUT_GEOMETRY.themeColors;
  const currentWidgetGeom = formData.layout_geometry[activeWidget] || {};

  return (
    <div className="template-studio-workspace">
      {/* 52px Top Compact Studio Bar */}
      <header className="studio-topbar">
        <div className="studio-topbar-left">
          <input
            type="text"
            value={formData.template_name}
            onChange={(e) => setFormData((p) => ({ ...p, template_name: e.target.value }))}
            className="studio-name-input"
            placeholder="Template Name"
            aria-label="Template Name"
          />
          <select
            value={formData.game_preset}
            onChange={(e) => setFormData((p) => ({ ...p, game_preset: e.target.value }))}
            className="studio-preset-select"
            aria-label="Game Preset"
          >
            <option value="Universal">Universal</option>
            <option value="BGMI">BGMI</option>
            <option value="Free Fire">Free Fire</option>
          </select>

          {message && (
            <span className={`studio-toast-pill ${message.type === 'error' ? 'is-error' : 'is-success'}`}>
              {message.text}
            </span>
          )}
        </div>

        <div className="studio-topbar-right">
          {editingId && (
            <button type="button" onClick={handleResetForm} className="studio-btn-secondary">
              + New
            </button>
          )}
          <button type="button" onClick={() => setShowSavedModal(true)} className="studio-btn-secondary">
            Saved Templates ({templates.length})
          </button>
          <button type="button" onClick={handleSave} disabled={saving} className="btn-esports studio-save-btn">
            {saving ? 'Saving...' : editingId ? 'Update Template' : 'Save Template'}
          </button>
        </div>
      </header>

      {/* Main Split Area */}
      <div className="studio-split-area">
        {/* Left Inspector Panel (410px, Internal Scroll Only) */}
        <aside className="studio-left-inspector">
          <div className="inspector-tabs">
            <button
              type="button"
              className={`inspector-tab-btn ${activeTab === 'theme' ? 'active' : ''}`}
              onClick={() => setActiveTab('theme')}
            >
              1. Theme &amp; Colors
            </button>
            <button
              type="button"
              className={`inspector-tab-btn ${activeTab === 'layout' ? 'active' : ''}`}
              onClick={() => setActiveTab('layout')}
            >
              2. Layout &amp; Positions
            </button>
            <button
              type="button"
              className={`inspector-tab-btn ${activeTab === 'graphics' ? 'active' : ''}`}
              onClick={() => setActiveTab('graphics')}
            >
              3. Extra Graphics ({formData.extra_elements.length})
            </button>
          </div>

          <div className="inspector-scroll-body">
            {/* TAB 1: THEME & COLORS */}
            {activeTab === 'theme' && (
              <div className="inspector-stack">
                <div className="inspector-section-title">Ready-Made Pro Themes</div>
                <div className="pro-themes-grid">
                  {PRO_THEMES.map((theme) => {
                    const isSelected =
                      themeColors.accentColor === theme.accentColor &&
                      themeColors.rowBgColor === theme.rowBgColor;
                    return (
                      <button
                        key={theme.id}
                        type="button"
                        onClick={() => applyThemePreset(theme)}
                        className={`pro-theme-card ${isSelected ? 'is-active' : ''}`}
                      >
                        <div className="theme-swatches-preview">
                          <span style={{ background: theme.rowBgColor }} />
                          <span style={{ background: theme.accentColor }} />
                          <span style={{ background: theme.aliveBarColor }} />
                        </div>
                        <span className="pro-theme-name">{theme.name}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="inspector-section-title" style={{ marginTop: 6 }}>
                  Custom Element Colors
                </div>
                <div className="color-pickers-list">
                  {[
                    { key: 'accentColor', label: 'Header & Accent Color' },
                    { key: 'rowBgColor', label: 'Card / Row Background' },
                    { key: 'textColor', label: 'Text & Numbers Color' },
                    { key: 'aliveBarColor', label: 'Alive Status Bars' },
                  ].map((item) => (
                    <label key={item.key} className="color-picker-row">
                      <span>{item.label}</span>
                      <div className="color-picker-right">
                        <span className="color-hex-code">{themeColors[item.key]}</span>
                        <input
                          type="color"
                          value={themeColors[item.key]}
                          onChange={(e) => updateThemeColor(item.key, e.target.value)}
                          className="color-native-input"
                        />
                      </div>
                    </label>
                  ))}
                </div>

                <div className="slider-card">
                  <div className="slider-card-head">
                    <span>Background Opacity</span>
                    <span className="mono-val">{Math.round(formData.bg_opacity * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min="0.4"
                    max="1"
                    step="0.02"
                    value={formData.bg_opacity}
                    onChange={(e) => setFormData((p) => ({ ...p, bg_opacity: Number(e.target.value) }))}
                    className="studio-range"
                  />
                </div>

                <div className="inspector-section-title" style={{ marginTop: 4 }}>
                  Leaderboard Columns
                </div>
                <div className="column-pills-grid">
                  {[
                    { key: 'show_rank', label: 'Rank' },
                    { key: 'show_logo', label: 'Logo' },
                    { key: 'show_alive_dots', label: 'Alive Bars' },
                    { key: 'show_kills', label: 'Kills' },
                    { key: 'show_total_pts', label: 'Total Points' },
                  ].map((col) => (
                    <button
                      key={col.key}
                      type="button"
                      onClick={() => setFormData((p) => ({ ...p, [col.key]: !p[col.key] }))}
                      className={`column-pill-btn ${formData[col.key] ? 'is-on' : ''}`}
                    >
                      {col.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 2: LAYOUT & POSITIONS */}
            {activeTab === 'layout' && (
              <div className="inspector-stack">
                <div className="inspector-section-title">Select Widget to Configure</div>
                <div className="widget-pills-grid">
                  {WIDGET_META.map((w) => (
                    <button
                      key={w.key}
                      type="button"
                      className={`widget-pill-btn ${activeWidget === w.key ? 'is-active' : ''}`}
                      onClick={() => {
                        setActiveWidget(w.key);
                        setSelectedCanvasId(w.key);
                      }}
                    >
                      {w.label}
                    </button>
                  ))}
                </div>

                {/* Selected Widget Controls */}
                <div className="widget-config-panel">
                  <div className="config-head-row">
                    <span className="config-widget-name">
                      {WIDGET_META.find((w) => w.key === activeWidget)?.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => updateWidgetGeometry(activeWidget, { visible: !currentWidgetGeom.visible })}
                      className={`vis-toggle-btn ${currentWidgetGeom.visible ? 'is-on' : ''}`}
                    >
                      {currentWidgetGeom.visible ? 'Visible' : 'Hidden'}
                    </button>
                  </div>

                  {/* Visual 3x3 Mini-Screen Position Pad */}
                  <div className="inspector-section-title">9-Point Screen Position</div>
                  <div className="nine-point-pad">
                    {NINE_POINTS.map((pt) => {
                      const isActive = currentWidgetGeom.anchor === pt.id;
                      return (
                        <button
                          key={pt.id}
                          type="button"
                          onClick={() => snapWidget9Point(activeWidget, pt)}
                          className={`nine-point-btn ${isActive ? 'is-active' : ''}`}
                        >
                          {pt.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Size / Scale Slider (60% - 140%) */}
                  <div className="slider-card">
                    <div className="slider-card-head">
                      <span>Widget Size / Scale</span>
                      <span className="mono-val">{Math.round((currentWidgetGeom.scale ?? 1) * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min="0.6"
                      max="1.4"
                      step="0.05"
                      value={currentWidgetGeom.scale ?? 1}
                      onChange={(e) => updateWidgetGeometry(activeWidget, { scale: Number(e.target.value) })}
                      className="studio-range"
                    />
                  </div>

                  {activeWidget === 'leaderboard' && (
                    <div className="slider-card">
                      <div className="slider-card-head">
                        <span>Leaderboard Width</span>
                        <span className="mono-val">{currentWidgetGeom.width ?? 350}px</span>
                      </div>
                      <input
                        type="range"
                        min="280"
                        max="480"
                        step="5"
                        value={currentWidgetGeom.width ?? 350}
                        onChange={(e) => updateWidgetGeometry('leaderboard', { width: Number(e.target.value) })}
                        className="studio-range"
                      />
                    </div>
                  )}

                  {/* Collapsible Fine-Tune X/Y */}
                  <button
                    type="button"
                    onClick={() => setShowFineTune((p) => !p)}
                    className="fine-tune-toggle"
                  >
                    <span>Fine-Tune X / Y Coordinates</span>
                    <span>{showFineTune ? '▲' : '▼'}</span>
                  </button>

                  {showFineTune && (
                    <div className="fine-tune-box">
                      <label className="slider-card">
                        <div className="slider-card-head">
                          <span>X Coordinate</span>
                          <span className="mono-val">{currentWidgetGeom.x ?? 0}px</span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="1920"
                          value={currentWidgetGeom.x ?? 0}
                          onChange={(e) => updateWidgetGeometry(activeWidget, { x: Number(e.target.value) })}
                          className="studio-range"
                        />
                      </label>
                      <label className="slider-card">
                        <div className="slider-card-head">
                          <span>Y Coordinate</span>
                          <span className="mono-val">{currentWidgetGeom.y ?? 0}px</span>
                        </div>
                        <input
                          type="range"
                          min="0"
                          max="1080"
                          value={currentWidgetGeom.y ?? 0}
                          onChange={(e) => updateWidgetGeometry(activeWidget, { y: Number(e.target.value) })}
                          className="studio-range"
                        />
                      </label>
                    </div>
                  )}
                </div>

                <label className="auto-top4-row">
                  <input
                    type="checkbox"
                    checked={formData.layout_geometry.autoTop4Mode !== false}
                    onChange={(e) =>
                      setFormData((p) => ({
                        ...p,
                        layout_geometry: { ...p.layout_geometry, autoTop4Mode: e.target.checked },
                      }))
                    }
                  />
                  <span>Auto-Switch to Top-4 Strip when &lt;= 4 Squads Alive</span>
                </label>
              </div>
            )}

            {/* TAB 3: EXTRA GRAPHICS */}
            {activeTab === 'graphics' && (
              <div className="inspector-stack">
                <button
                  type="button"
                  onClick={() => extraInputRef.current?.click()}
                  className="upload-graphic-btn"
                >
                  <input
                    ref={extraInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/svg+xml"
                    multiple
                    onChange={handleExtraImageUpload}
                    style={{ display: 'none' }}
                  />
                  <span>+ Upload PNG / Logo / Frame ({formData.extra_elements.length}/5)</span>
                </button>

                {formData.extra_elements.length === 0 ? (
                  <p className="empty-graphics-note">
                    Upload sponsor logos, caster frames, or custom badges to place anywhere on the 1920x1080 canvas.
                  </p>
                ) : (
                  <div className="extra-cards-list">
                    {formData.extra_elements.map((el) => (
                      <div
                        key={el.id}
                        className={`extra-item-card ${selectedCanvasId === el.id ? 'is-selected' : ''}`}
                        onClick={() => setSelectedCanvasId(el.id)}
                      >
                        <div className="extra-item-head">
                          <img src={resolveAssetUrl(el.url)} alt={el.label} className="extra-item-thumb" />
                          <input
                            type="text"
                            value={el.label || ''}
                            onChange={(e) => updateExtraElement(el.id, { label: e.target.value })}
                            className="extra-item-label"
                            placeholder="Label"
                          />
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeExtraElement(el.id);
                            }}
                            className="extra-item-del"
                            title="Delete"
                          >
                            ×
                          </button>
                        </div>

                        <div className="nine-point-pad">
                          {NINE_POINTS.map((pt) => (
                            <button
                              key={pt.id}
                              type="button"
                              onClick={() =>
                                updateExtraElement(el.id, { x: pt.x, y: pt.y, anchor: pt.id })
                              }
                              className={`nine-point-btn ${el.anchor === pt.id ? 'is-active' : ''}`}
                            >
                              {pt.label}
                            </button>
                          ))}
                        </div>

                        <div className="slider-card">
                          <div className="slider-card-head">
                            <span>Size (Width)</span>
                            <span className="mono-val">{el.width ?? 180}px</span>
                          </div>
                          <input
                            type="range"
                            min="50"
                            max="500"
                            value={el.width ?? 180}
                            onChange={(e) => updateExtraElement(el.id, { width: Number(e.target.value) })}
                            className="studio-range"
                          />
                        </div>

                        <div className="slider-card">
                          <div className="slider-card-head">
                            <span>Opacity</span>
                            <span className="mono-val">{Math.round((el.opacity ?? 1) * 100)}%</span>
                          </div>
                          <input
                            type="range"
                            min="0.1"
                            max="1"
                            step="0.05"
                            value={el.opacity ?? 1}
                            onChange={(e) => updateExtraElement(el.id, { opacity: Number(e.target.value) })}
                            className="studio-range"
                          />
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            setShowExtraFineTuneId((prev) => (prev === el.id ? null : el.id))
                          }
                          className="fine-tune-toggle"
                        >
                          <span>Fine-Tune X / Y</span>
                          <span>{showExtraFineTuneId === el.id ? '▲' : '▼'}</span>
                        </button>

                        {showExtraFineTuneId === el.id && (
                          <div className="fine-tune-box">
                            <label className="slider-card">
                              <div className="slider-card-head">
                                <span>X</span>
                                <span className="mono-val">{el.x}px</span>
                              </div>
                              <input
                                type="range"
                                min="0"
                                max="1920"
                                value={el.x}
                                onChange={(e) => updateExtraElement(el.id, { x: Number(e.target.value) })}
                                className="studio-range"
                              />
                            </label>
                            <label className="slider-card">
                              <div className="slider-card-head">
                                <span>Y</span>
                                <span className="mono-val">{el.y}px</span>
                              </div>
                              <input
                                type="range"
                                min="0"
                                max="1080"
                                value={el.y}
                                onChange={(e) => updateExtraElement(el.id, { y: Number(e.target.value) })}
                                className="studio-range"
                              />
                            </label>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </aside>

        {/* Right Pinned Live Preview Stage */}
        <section className="studio-preview-stage">
          <div className="preview-stage-bar">
            <div className="preview-stage-status">
              <span className="monitor-rec-dot" />
              <span>LIVE 1920×1080 PREVIEW</span>
            </div>

            <div className="preview-bg-pills">
              {[
                { id: 'arena', label: 'Arena Dark' },
                { id: 'sky', label: 'Light Sky Test' },
                { id: 'grid', label: 'Grid' },
              ].map((bg) => (
                <button
                  key={bg.id}
                  type="button"
                  onClick={() => setBackdropType(bg.id)}
                  className={`preview-bg-btn ${backdropType === bg.id ? 'is-active' : ''}`}
                >
                  {bg.label}
                </button>
              ))}
            </div>
          </div>

          <div className="preview-monitor-frame">
            <div className="studio-16x9-viewport">
              <OverlayRenderer
                tournament={{
                  tournament_name: formData.template_name || 'CHAMPIONSHIP SERIES',
                  game_name: formData.game_preset === 'Universal' ? 'FINALS' : formData.game_preset,
                }}
                template={formData}
                teams={MOCK_TEAMS}
                matchLabel="GAME 1"
                stageLabel="GRAND FINALS"
                widgetVisibility={{
                  hideAll: false,
                  autoTop4Mode: false,
                  showLeaderboard: formData.layout_geometry.leaderboard.visible,
                  showTelemetryBar: formData.layout_geometry.telemetryBar.visible,
                  showTop4: formData.layout_geometry.top4Box.visible,
                  showMatchRibbon: formData.layout_geometry.matchRibbon.visible,
                  showTournamentPill: formData.layout_geometry.tournamentPill.visible,
                  showExtraGraphics: true,
                  showTotalPts: formData.show_total_pts,
                }}
                backdropClass={`studio-backdrop-${backdropType}`}
                editable={true}
                selectedId={selectedCanvasId}
                onSelectElement={(id) => {
                  setSelectedCanvasId(id);
                  if (WIDGET_META.some((w) => w.key === id)) {
                    setActiveWidget(id);
                  }
                }}
                onDragElement={handleCanvasDrag}
              />
            </div>
          </div>
        </section>
      </div>

      {/* Saved Templates Modal */}
      {showSavedModal && (
        <div className="studio-modal-backdrop" onClick={() => setShowSavedModal(false)}>
          <div className="studio-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="studio-modal-head">
              <h3>Saved Templates ({templates.length})</h3>
              <button type="button" onClick={() => setShowSavedModal(false)} className="studio-modal-close">
                ×
              </button>
            </div>
            <div className="studio-modal-body">
              {loading ? (
                <div style={{ padding: 24, textAlign: 'center' }}>Loading templates...</div>
              ) : templates.length === 0 ? (
                <p className="empty-graphics-note">No saved templates yet.</p>
              ) : (
                <div className="saved-templates-list">
                  {templates.map((tmpl) => (
                    <div key={tmpl.id} className={`saved-template-row ${editingId === tmpl.id ? 'is-active' : ''}`}>
                      <div>
                        <div className="saved-tmpl-name">{tmpl.template_name}</div>
                        <div className="saved-tmpl-meta">
                          {tmpl.game_preset || 'Universal'} • {tmpl.extra_elements?.length || 0} graphics
                        </div>
                      </div>
                      <div className="saved-tmpl-actions">
                        <button type="button" onClick={() => handleLoadTemplate(tmpl)} className="studio-btn-secondary">
                          Load
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteTemplate(tmpl.id, tmpl.template_name)}
                          className="studio-btn-danger"
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default TemplateBuilder;
