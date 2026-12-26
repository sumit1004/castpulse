import React, { useState, useEffect, useRef, useMemo } from 'react';
import { tournamentsApi, templatesApi } from '../api/client';
import { getMediaUrl } from '../utils/mediaUrl';
import { generateTeamTag, isGenericTeamName, isGenericTeamTag, resolveTeamTag } from '../utils/teamTag';
import {
  parseBulkTeamList,
  classifyAndMatchAssetFiles,
  validateAssetFile,
  normalizeTeamWords,
} from '../utils/bulkTeamImport';
import CrownIcon from './CrownIcon';
import './TournamentFormModal.css';

const BGMI_DEFAULT_POINTS = [10, 6, 5, 4, 3, 2, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0];
const FF_DEFAULT_POINTS = [12, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0, 0];

const GAME_MAPS = {
  BGMI: ['Erangel', 'Miramar', 'Sanhok', 'Vikendi'],
  'Free Fire': ['Bermuda', 'Purgatory', 'Kalahari', 'Alpine', 'Nexterra'],
};

const LOBBY_PRESETS = [12, 16, 20, 24, 32];

const STAGES = [
  { id: 1, kicker: 'Stage 1', label: 'Configuration' },
  { id: 2, kicker: 'Stage 2', label: 'Team List' },
  { id: 3, kicker: 'Stage 3', label: 'Team Assets' },
  { id: 4, kicker: 'Stage 4', label: 'Review & Launch' },
];

function createEmptyTeamSlot(slot) {
  return {
    id: null,
    slot,
    name: `Team ${slot}`,
    tag: `T${slot}`,
    tagManuallyEdited: false,
    isUnfilledWarning: false,
    logoFile: null,
    logoPreviewUrl: null,
    existingLogoUrl: null,
    removeLogo: false,
    logoManual: false,
    imageFile: null,
    imagePreviewUrl: null,
    existingImageUrl: null,
    removeImage: false,
    imageManual: false,
  };
}

const TournamentFormModal = ({
  isOpen,
  mode = 'create', // 'create' | 'edit'
  tournamentId = null,
  onClose,
  onSuccess,
}) => {
  const isEdit = mode === 'edit';

  const [activeStage, setActiveStage] = useState(1);
  const [templates, setTemplates] = useState([]);
  const [loadingInit, setLoadingInit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [formError, setFormError] = useState(null);
  const [hasScoringStarted, setHasScoringStarted] = useState(false);
  const [hasChampionRushLock, setHasChampionRushLock] = useState(false);

  const [formData, setFormData] = useState({
    tournament_name: '',
    game_name: 'BGMI',
    template_id: '',
    total_teams: 16,
    kill_point_value: 1,
    current_match_number: 1,
    current_map_name: 'Erangel',
    match_label: 'GAME 1',
    stage_label: 'GRAND FINALS',
    placement_points: [...BGMI_DEFAULT_POINTS],
    champion_rush_enabled: false,
    champion_rush_target: '',
    respawn_enabled: true,
  });

  const [roster, setRoster] = useState(() =>
    Array.from({ length: 16 }, (_, i) => createEmptyTeamSlot(i + 1))
  );

  // Stage 2: Bulk Team Name Import state
  const [bulkTeamText, setBulkTeamText] = useState('');
  const [importFeedback, setImportFeedback] = useState(null);

  // Stage 3: Bulk Asset Matching, Conflicts, Replacements & Unassigned state
  const [dragOverZone, setDragOverZone] = useState(null);
  const [assetConflicts, setAssetConflicts] = useState([]);
  const [pendingReplacements, setPendingReplacements] = useState([]);
  const [unassignedAssets, setUnassignedAssets] = useState([]);
  const [invalidUploadFiles, setInvalidUploadFiles] = useState([]);
  const [lightboxAsset, setLightboxAsset] = useState(null);

  // Stage 4: Missing optional asset confirmation
  const [confirmMissingAssets, setConfirmMissingAssets] = useState(false);

  // Track all created blob URLs to revoke safely on replace/remove/unmount
  const trackedBlobUrlsRef = useRef(new Set());

  const createTrackedUrl = (file) => {
    const url = URL.createObjectURL(file);
    trackedBlobUrlsRef.current.add(url);
    return url;
  };

  const revokeTrackedUrl = (url) => {
    if (url && typeof url === 'string' && url.startsWith('blob:')) {
      URL.revokeObjectURL(url);
      trackedBlobUrlsRef.current.delete(url);
    }
  };

  const revokeAllTrackedUrls = () => {
    for (const url of trackedBlobUrlsRef.current) {
      URL.revokeObjectURL(url);
    }
    trackedBlobUrlsRef.current.clear();
  };

  useEffect(() => {
    return () => {
      revokeAllTrackedUrls();
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    const init = async () => {
      setFormError(null);
      setImportFeedback(null);
      setBulkTeamText('');
      setAssetConflicts([]);
      setPendingReplacements([]);
      setUnassignedAssets([]);
      setInvalidUploadFiles([]);
      setConfirmMissingAssets(false);
      setUploadProgress(0);
      setActiveStage(1);
      setLoadingInit(true);
      revokeAllTrackedUrls();

      try {
        const tmplRes = await templatesApi.list();
        const tmplList = tmplRes.data?.templates || [];
        if (!active) return;
        setTemplates(tmplList);

        if (isEdit && tournamentId) {
          const tRes = await tournamentsApi.get(tournamentId);
          const t = tRes.data?.tournament;
          if (!active || !t) return;

          setHasScoringStarted(Boolean(t.has_scoring_started));
          setHasChampionRushLock(Boolean(t.has_champion_rush_lock));

          const pts = Array.isArray(t.placement_points)
            ? t.placement_points
            : (() => {
                try {
                  const parsed = JSON.parse(t.placement_points_json || '[]');
                  return Array.isArray(parsed) ? parsed : [];
                } catch {
                  return [];
                }
              })();
          const count = Number(t.total_teams) || t.teams?.length || 16;
          const paddedPts = Array.from({ length: count }, (_, idx) => Number(pts[idx] ?? 0));

          setFormData({
            tournament_name: t.tournament_name || '',
            game_name: t.game_name || 'BGMI',
            template_id: t.template_id ? String(t.template_id) : '',
            total_teams: count,
            kill_point_value: Number.isFinite(Number(t.kill_point_value)) ? Number(t.kill_point_value) : 1,
            current_match_number: Number(t.current_match_number) || 1,
            current_map_name: t.current_map_name || (t.game_name === 'Free Fire' ? 'Bermuda' : 'Erangel'),
            match_label: t.match_label || `GAME ${t.current_match_number || 1}`,
            stage_label: t.stage_label || 'GRAND FINALS',
            placement_points: paddedPts,
            champion_rush_enabled: Boolean(t.champion_rush_enabled),
            champion_rush_target: t.champion_rush_target ? String(t.champion_rush_target) : '',
            respawn_enabled: t.respawn_enabled === undefined ? true : Boolean(t.respawn_enabled),
          });

          const sortedTeams = [...(t.teams || [])].sort(
            (a, b) => (a.slot_number || 0) - (b.slot_number || 0)
          );
          setRoster(
            sortedTeams.map((team) => {
              const resolvedTag = resolveTeamTag(team.team_name, team.team_tag, team.slot_number);
              const hadCustomTag = !isGenericTeamTag(team.team_tag) && !isGenericTeamName(team.team_name);
              return {
                id: team.id,
                slot: team.slot_number,
                name: team.team_name || `Team ${team.slot_number}`,
                tag: resolvedTag,
                tagManuallyEdited: hadCustomTag,
                isUnfilledWarning: false,
                logoFile: null,
                logoPreviewUrl: null,
                existingLogoUrl: team.team_logo_url || null,
                removeLogo: false,
                logoManual: Boolean(team.team_logo_url),
                imageFile: null,
                imagePreviewUrl: null,
                existingImageUrl: team.team_image_url || null,
                removeImage: false,
                imageManual: Boolean(team.team_image_url),
              };
            })
          );
        } else {
          setHasScoringStarted(false);
          setHasChampionRushLock(false);
          setFormData({
            tournament_name: '',
            game_name: 'BGMI',
            template_id: tmplList[0]?.id ? String(tmplList[0].id) : '',
            total_teams: 16,
            kill_point_value: 1,
            current_match_number: 1,
            current_map_name: 'Erangel',
            match_label: 'GAME 1',
            stage_label: 'GRAND FINALS',
            placement_points: [...BGMI_DEFAULT_POINTS],
            champion_rush_enabled: false,
            respawn_enabled: true,
            champion_rush_target: '',
          });
          setRoster(Array.from({ length: 16 }, (_, i) => createEmptyTeamSlot(i + 1)));
        }
      } catch (err) {
        if (active) {
          setFormError(err.response?.data?.error || 'Failed to load tournament details.');
        }
      } finally {
        if (active) setLoadingInit(false);
      }
    };

    init();
    return () => {
      active = false;
    };
  }, [isOpen, isEdit, tournamentId]);

  const liveBulkPreview = useMemo(() => {
    if (!bulkTeamText.trim()) return null;
    return parseBulkTeamList(bulkTeamText, formData.total_teams, 64);
  }, [bulkTeamText, formData.total_teams]);

  // Verification Summary Counters
  const verificationSummary = useMemo(() => {
    const totalTeams = roster.length;
    let matchedLogos = 0;
    let matchedImages = 0;
    let missingLogos = 0;
    let missingImages = 0;

    for (const team of roster) {
      const hasLogo = Boolean(team.logoFile || (!team.removeLogo && team.existingLogoUrl));
      const hasImage = Boolean(team.imageFile || (!team.removeImage && team.existingImageUrl));
      if (hasLogo) matchedLogos += 1;
      else missingLogos += 1;
      if (hasImage) matchedImages += 1;
      else missingImages += 1;
    }

    const totalMissing = missingLogos + missingImages;
    const conflictCount = assetConflicts.length + pendingReplacements.length;
    const unassignedCount = unassignedAssets.length + invalidUploadFiles.length;

    return {
      totalTeams,
      matchedLogos,
      matchedImages,
      missingLogos,
      missingImages,
      totalMissing,
      unassignedCount,
      conflictCount,
    };
  }, [roster, assetConflicts, pendingReplacements, unassignedAssets, invalidUploadFiles]);

  if (!isOpen) return null;

  const resizeLobby = (nextCount, nextGameName = null) => {
    if (isEdit && hasScoringStarted) return;
    const clamped = Math.max(2, Math.min(64, parseInt(nextCount, 10) || 12));

    setFormData((prev) => {
      const nextPts = Array.from({ length: clamped }, (_, i) => prev.placement_points[i] ?? 0);
      return {
        ...prev,
        ...(nextGameName ? { game_name: nextGameName } : {}),
        total_teams: clamped,
        placement_points: nextPts,
      };
    });

    setRoster((prevRoster) => {
      if (prevRoster.length > clamped) {
        prevRoster.slice(clamped).forEach((t) => {
          revokeTrackedUrl(t.logoPreviewUrl);
          revokeTrackedUrl(t.imagePreviewUrl);
        });
      }
      return Array.from({ length: clamped }, (_, i) => {
        const existing = prevRoster[i];
        if (existing) return { ...existing, slot: i + 1 };
        return createEmptyTeamSlot(i + 1);
      });
    });
  };

  const handleGameChange = (gameName) => {
    if (isEdit && hasScoringStarted) return;
    const isFF = gameName === 'Free Fire';
    const defaultTotal = isFF ? 12 : 16;
    const defaultPts = isFF ? [...FF_DEFAULT_POINTS] : [...BGMI_DEFAULT_POINTS];
    const defaultMap = (GAME_MAPS[gameName] || GAME_MAPS.BGMI)[0];

    setFormData((prev) => ({
      ...prev,
      game_name: gameName,
      total_teams: defaultTotal,
      current_map_name: defaultMap,
      placement_points: defaultPts,
    }));

    setRoster((prevRoster) => {
      if (prevRoster.length > defaultTotal) {
        prevRoster.slice(defaultTotal).forEach((t) => {
          revokeTrackedUrl(t.logoPreviewUrl);
          revokeTrackedUrl(t.imagePreviewUrl);
        });
      }
      return Array.from({ length: defaultTotal }, (_, i) => {
        const existing = prevRoster[i];
        if (existing) return { ...existing, slot: i + 1 };
        return createEmptyTeamSlot(i + 1);
      });
    });
  };

  const handlePlacementPointChange = (index, val) => {
    const pts = Math.max(0, parseInt(val, 10) || 0);
    setFormData((prev) => {
      const next = [...prev.placement_points];
      next[index] = pts;
      return { ...prev, placement_points: next };
    });
  };

  const handleNameChange = (index, newName) => {
    setRoster((prev) => {
      const updated = [...prev];
      const current = updated[index];
      const nextTag = current.tagManuallyEdited
        ? current.tag
        : generateTeamTag(newName, current.slot);
      updated[index] = {
        ...current,
        name: newName,
        tag: nextTag,
        isUnfilledWarning: false,
      };
      return updated;
    });
  };

  const handleTagChange = (index, newTag) => {
    const clean = newTag.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
    setRoster((prev) => {
      const updated = [...prev];
      const current = updated[index];
      updated[index] = {
        ...current,
        tag: clean,
        tagManuallyEdited: clean.length > 0,
      };
      return updated;
    });
  };

  // Stage 2: Apply Bulk Team Import
  const handleApplyBulkTeamImport = (expandLobbyToFit = false) => {
    if (!bulkTeamText.trim()) {
      setImportFeedback({
        type: 'error',
        message: 'Paste at least one team name before importing.',
        parsed: null,
      });
      return;
    }

    const parsed = parseBulkTeamList(bulkTeamText, formData.total_teams, 64);
    let targetLobby = formData.total_teams;

    if (expandLobbyToFit && (!isEdit || !hasScoringStarted) && parsed.effectiveRequiredLobby > targetLobby) {
      targetLobby = parsed.effectiveRequiredLobby;
      resizeLobby(targetLobby);
    }

    setRoster((prevRoster) => {
      const baseList = Array.from({ length: targetLobby }, (_, i) => {
        const existing = prevRoster[i];
        return existing ? { ...existing, slot: i + 1 } : createEmptyTeamSlot(i + 1);
      });

      return baseList.map((existingTeam) => {
        const assigned = parsed.slotAssignments.get(existingTeam.slot);
        if (!assigned) {
          return {
            ...existingTeam,
            isUnfilledWarning: parsed.isFewerThanLobby,
          };
        }

        const sameName =
          normalizeTeamWords(existingTeam.name) === normalizeTeamWords(assigned.name);
        const nextTag = sameName
          ? existingTeam.tag
          : generateTeamTag(assigned.name, existingTeam.slot);

        return {
          ...existingTeam,
          name: assigned.name,
          tag: nextTag,
          tagManuallyEdited: sameName ? existingTeam.tagManuallyEdited : false,
          isUnfilledWarning: false,
        };
      });
    });

    setImportFeedback({
      type: parsed.duplicateSlots.length || parsed.invalidSlots.length || parsed.isMoreThanLobby ? 'warn' : 'success',
      message: `Imported ${Math.min(parsed.orderedEntries.length, targetLobby)} team(s) into roster slots.`,
      parsed: parseBulkTeamList(bulkTeamText, targetLobby, 64),
    });
  };

  // Individual asset change (takes manual precedence)
  const handleIndividualAssetChange = (index, assetType, file) => {
    setFormError(null);
    if (!file) return;
    const err = validateAssetFile(file);
    if (err) {
      setFormError(err);
      return;
    }

    const previewUrl = createTrackedUrl(file);
    setRoster((prev) => {
      const updated = [...prev];
      const current = updated[index];
      if (assetType === 'logo') {
        revokeTrackedUrl(current.logoPreviewUrl);
        updated[index] = {
          ...current,
          logoFile: file,
          logoPreviewUrl: previewUrl,
          removeLogo: false,
          logoManual: true,
        };
      } else {
        revokeTrackedUrl(current.imagePreviewUrl);
        updated[index] = {
          ...current,
          imageFile: file,
          imagePreviewUrl: previewUrl,
          removeImage: false,
          imageManual: true,
        };
      }
      return updated;
    });
  };

  const handleRemoveAsset = (index, assetType) => {
    setRoster((prev) => {
      const updated = [...prev];
      const current = updated[index];
      if (assetType === 'logo') {
        revokeTrackedUrl(current.logoPreviewUrl);
        updated[index] = {
          ...current,
          logoFile: null,
          logoPreviewUrl: null,
          existingLogoUrl: null,
          removeLogo: true,
          logoManual: false,
        };
      } else {
        revokeTrackedUrl(current.imagePreviewUrl);
        updated[index] = {
          ...current,
          imageFile: null,
          imagePreviewUrl: null,
          existingImageUrl: null,
          removeImage: true,
          imageManual: false,
        };
      }
      return updated;
    });
  };

  // Stage 3: Smart Bulk Asset Upload & Matching
  const handleBulkFilesSelected = (fileList, uploadMode) => {
    if (!fileList || fileList.length === 0) return;
    setFormError(null);

    const { matchedAssignments, conflicts, unassigned, invalidFiles } =
      classifyAndMatchAssetFiles(fileList, roster, uploadMode);

    const newReplacements = [];
    const autoApplyMap = new Map(); // `${slot}:${category}` -> candidate

    for (const cand of matchedAssignments) {
      const targetTeam = roster.find((t) => t.slot === cand.slot);
      if (!targetTeam) continue;

      const hasExistingAsset =
        cand.category === 'logo'
          ? Boolean(targetTeam.logoFile || (!targetTeam.removeLogo && targetTeam.existingLogoUrl))
          : Boolean(targetTeam.imageFile || (!targetTeam.removeImage && targetTeam.existingImageUrl));

      const previewUrl = createTrackedUrl(cand.file);

      if (hasExistingAsset) {
        // Respect manual/existing precedence: require explicit confirmation before replacing!
        newReplacements.push({
          id: `rep_${cand.slot}_${cand.category}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          slot: cand.slot,
          teamName: targetTeam.name,
          category: cand.category,
          file: cand.file,
          filename: cand.filename,
          previewUrl,
        });
      } else {
        autoApplyMap.set(`${cand.slot}:${cand.category}`, { ...cand, previewUrl });
      }
    }

    if (autoApplyMap.size > 0) {
      setRoster((prev) =>
        prev.map((team) => {
          const next = { ...team };
          const logoMatch = autoApplyMap.get(`${team.slot}:logo`);
          const imageMatch = autoApplyMap.get(`${team.slot}:image`);

          if (logoMatch) {
            revokeTrackedUrl(next.logoPreviewUrl);
            next.logoFile = logoMatch.file;
            next.logoPreviewUrl = logoMatch.previewUrl;
            next.removeLogo = false;
          }
          if (imageMatch) {
            revokeTrackedUrl(next.imagePreviewUrl);
            next.imageFile = imageMatch.file;
            next.imagePreviewUrl = imageMatch.previewUrl;
            next.removeImage = false;
          }
          return next;
        })
      );
    }

    if (newReplacements.length > 0) {
      setPendingReplacements((prev) => [...prev, ...newReplacements]);
    }

    if (conflicts.length > 0) {
      const enrichedConflicts = conflicts.map((conf) => ({
        ...conf,
        candidates: conf.candidates.map((c) => ({
          ...c,
          previewUrl: createTrackedUrl(c.file),
        })),
      }));
      setAssetConflicts((prev) => [...prev, ...enrichedConflicts]);
    }

    if (unassigned.length > 0) {
      const enrichedUnassigned = unassigned.map((u) => ({
        ...u,
        previewUrl: createTrackedUrl(u.file),
      }));
      setUnassignedAssets((prev) => [...prev, ...enrichedUnassigned]);
    }

    if (invalidFiles.length > 0) {
      setInvalidUploadFiles((prev) => [...prev, ...invalidFiles]);
    }
  };

  // Conflict Resolution
  const handleResolveConflict = (conflictId, chosenCandidateId) => {
    const conflict = assetConflicts.find((c) => c.id === conflictId);
    if (!conflict) return;

    const chosen = conflict.candidates.find((c) => c.id === chosenCandidateId);
    conflict.candidates.forEach((c) => {
      if (!chosen || c.id !== chosen.id) {
        revokeTrackedUrl(c.previewUrl);
      }
    });

    if (chosen) {
      setRoster((prev) =>
        prev.map((team) => {
          if (team.slot !== conflict.slot) return team;
          if (conflict.category === 'logo') {
            revokeTrackedUrl(team.logoPreviewUrl);
            return {
              ...team,
              logoFile: chosen.file,
              logoPreviewUrl: chosen.previewUrl,
              removeLogo: false,
              logoManual: true,
            };
          }
          revokeTrackedUrl(team.imagePreviewUrl);
          return {
            ...team,
            imageFile: chosen.file,
            imagePreviewUrl: chosen.previewUrl,
            removeImage: false,
            imageManual: true,
          };
        })
      );
    }

    setAssetConflicts((prev) => prev.filter((c) => c.id !== conflictId));
  };

  // Pending Replacement Confirmation
  const handleConfirmSingleReplacement = (repId, accept) => {
    const rep = pendingReplacements.find((r) => r.id === repId);
    if (!rep) return;

    if (accept) {
      setRoster((prev) =>
        prev.map((team) => {
          if (team.slot !== rep.slot) return team;
          if (rep.category === 'logo') {
            revokeTrackedUrl(team.logoPreviewUrl);
            return {
              ...team,
              logoFile: rep.file,
              logoPreviewUrl: rep.previewUrl,
              removeLogo: false,
              logoManual: true,
            };
          }
          revokeTrackedUrl(team.imagePreviewUrl);
          return {
            ...team,
            imageFile: rep.file,
            imagePreviewUrl: rep.previewUrl,
            removeImage: false,
            imageManual: true,
          };
        })
      );
    } else {
      revokeTrackedUrl(rep.previewUrl);
    }

    setPendingReplacements((prev) => prev.filter((r) => r.id !== repId));
  };

  const handleBulkConfirmReplacements = (acceptAll) => {
    if (acceptAll) {
      const byKey = new Map();
      for (const rep of pendingReplacements) {
        const key = `${rep.slot}:${rep.category}`;
        if (byKey.has(key)) {
          revokeTrackedUrl(byKey.get(key).previewUrl);
        }
        byKey.set(key, rep);
      }
      setRoster((prev) =>
        prev.map((team) => {
          const next = { ...team };
          const logoRep = byKey.get(`${team.slot}:logo`);
          const imgRep = byKey.get(`${team.slot}:image`);
          if (logoRep) {
            revokeTrackedUrl(next.logoPreviewUrl);
            next.logoFile = logoRep.file;
            next.logoPreviewUrl = logoRep.previewUrl;
            next.removeLogo = false;
            next.logoManual = true;
          }
          if (imgRep) {
            revokeTrackedUrl(next.imagePreviewUrl);
            next.imageFile = imgRep.file;
            next.imagePreviewUrl = imgRep.previewUrl;
            next.removeImage = false;
            next.imageManual = true;
          }
          return next;
        })
      );
    } else {
      pendingReplacements.forEach((rep) => revokeTrackedUrl(rep.previewUrl));
    }
    setPendingReplacements([]);
  };

  // Unassigned Assets Management
  const handleUpdateUnassigned = (id, field, value) => {
    setUnassignedAssets((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    );
  };

  const handleAssignUnassigned = (id) => {
    const item = unassignedAssets.find((u) => u.id === id);
    if (!item || !item.selectedSlot) return;
    const slotNum = parseInt(item.selectedSlot, 10);
    const cat = item.selectedCategory || 'logo';

    setRoster((prev) =>
      prev.map((team) => {
        if (team.slot !== slotNum) return team;
        if (cat === 'logo') {
          revokeTrackedUrl(team.logoPreviewUrl);
          return {
            ...team,
            logoFile: item.file,
            logoPreviewUrl: item.previewUrl,
            removeLogo: false,
            logoManual: true,
          };
        }
        revokeTrackedUrl(team.imagePreviewUrl);
        return {
          ...team,
          imageFile: item.file,
          imagePreviewUrl: item.previewUrl,
          removeImage: false,
          imageManual: true,
        };
      })
    );

    setUnassignedAssets((prev) => prev.filter((u) => u.id !== id));
  };

  const handleRemoveUnassigned = (id) => {
    const item = unassignedAssets.find((u) => u.id === id);
    if (item) revokeTrackedUrl(item.previewUrl);
    setUnassignedAssets((prev) => prev.filter((u) => u.id !== id));
  };

  const validateChampionRush = () => {
    if (!formData.champion_rush_enabled) return null;
    const raw = String(formData.champion_rush_target ?? '').trim();
    if (!raw) return 'Champion Rush Target Points is required when Champion Rush is enabled.';
    if (!/^\d+$/.test(raw)) return 'Champion Rush Target Points must be a positive whole number.';
    const num = parseInt(raw, 10);
    if (!Number.isInteger(num) || num <= 0) {
      return 'Champion Rush Target Points must be greater than 0.';
    }
    return null;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError(null);

    if (!formData.tournament_name.trim()) {
      setFormError('Tournament title is required.');
      setActiveStage(1);
      return;
    }

    const crErr = validateChampionRush();
    if (crErr) {
      setFormError(crErr);
      setActiveStage(1);
      return;
    }

    if (assetConflicts.length > 0 || pendingReplacements.length > 0) {
      setFormError('Please resolve or discard all conflicting / pending replacement assets before submitting.');
      setActiveStage(3);
      return;
    }

    if (verificationSummary.totalMissing > 0 && activeStage !== 4) {
      setActiveStage(4);
      return;
    }

    if (verificationSummary.totalMissing > 0 && !confirmMissingAssets) {
      setFormError('Some teams are missing optional logos or team images. Confirm below to continue anyway, or upload them in Stage 3.');
      setActiveStage(4);
      return;
    }

    setSaving(true);
    setUploadProgress(0);
    try {
      const data = new FormData();
      data.append('tournament_name', formData.tournament_name.trim());
      if (!isEdit || !hasScoringStarted) {
        data.append('game_name', formData.game_name);
        data.append('total_teams', String(formData.total_teams));
      }
      data.append('template_id', formData.template_id || '');
      data.append('kill_point_value', String(Math.max(0, parseInt(formData.kill_point_value, 10) || 0)));
      data.append('current_map_name', formData.current_map_name);
      data.append('placement_points_json', JSON.stringify(formData.placement_points));
      data.append('respawn_enabled', String(Boolean(formData.respawn_enabled)));

      if (!isEdit) {
        data.append('current_match_number', String(formData.current_match_number));
        data.append('match_label', `GAME ${formData.current_match_number}`);
      } else {
        data.append('match_label', formData.match_label || `GAME ${formData.current_match_number}`);
        data.append('stage_label', formData.stage_label || 'GRAND FINALS');
      }

      if (!isEdit || !hasChampionRushLock) {
        data.append('champion_rush_enabled', String(Boolean(formData.champion_rush_enabled)));
        if (formData.champion_rush_enabled) {
          data.append('champion_rush_target', String(parseInt(formData.champion_rush_target, 10)));
        }
      }

      // Append ONLY assigned assets (never unassigned/invalid files)
      roster.forEach((team, idx) => {
        const slot = idx + 1;
        const finalTag = resolveTeamTag(team.name, team.tag, slot);
        if (isEdit && team.id) {
          data.append(`team_name_id_${team.id}`, team.name.trim() || `Team ${slot}`);
          data.append(`team_tag_id_${team.id}`, finalTag);
          if (team.logoFile) {
            data.append(`team_logo_id_${team.id}`, team.logoFile);
          } else if (team.removeLogo) {
            data.append(`remove_team_logo_id_${team.id}`, 'true');
          }
          if (team.imageFile) {
            data.append(`team_image_id_${team.id}`, team.imageFile);
          } else if (team.removeImage) {
            data.append(`remove_team_image_id_${team.id}`, 'true');
          }
        } else {
          data.append(`team_name_${slot}`, team.name.trim() || `Team ${slot}`);
          data.append(`team_tag_${slot}`, finalTag);
          if (team.logoFile) {
            data.append(`team_logo_slot_${slot}`, team.logoFile);
          }
          if (team.imageFile) {
            data.append(`team_image_slot_${slot}`, team.imageFile);
          }
        }
      });

      const onUploadProgress = (evt) => {
        if (evt.total) {
          setUploadProgress(Math.round((evt.loaded * 100) / evt.total));
        }
      };

      const res = isEdit
        ? await tournamentsApi.update(tournamentId, data, { onUploadProgress })
        : await tournamentsApi.create(data, { onUploadProgress });

      onSuccess?.(res.data?.tournament);
    } catch (err) {
      setFormError(err.response?.data?.error || `Failed to ${isEdit ? 'update' : 'create'} tournament`);
    } finally {
      setSaving(false);
    }
  };

  const getTeamLogoSrc = (team) =>
    team.logoPreviewUrl || (!team.removeLogo && team.existingLogoUrl ? getMediaUrl(team.existingLogoUrl) : null);
  const getTeamImageSrc = (team) =>
    team.imagePreviewUrl || (!team.removeImage && team.existingImageUrl ? getMediaUrl(team.existingImageUrl) : null);

  const getTeamRowStatus = (team) => {
    const hasConflict =
      assetConflicts.some((c) => c.slot === team.slot) ||
      pendingReplacements.some((r) => r.slot === team.slot);
    if (hasConflict) return { key: 'conflict', label: 'Conflict', cls: 'is-conflict' };

    const hasLogo = Boolean(getTeamLogoSrc(team));
    const hasImg = Boolean(getTeamImageSrc(team));
    if (hasLogo && hasImg) return { key: 'matched', label: 'Matched', cls: 'is-matched' };
    if (!hasLogo && !hasImg) return { key: 'missing-both', label: 'Missing Assets', cls: 'is-partial' };
    if (!hasLogo) return { key: 'missing-logo', label: 'Missing Logo', cls: 'is-partial' };
    return { key: 'missing-image', label: 'Missing Image', cls: 'is-partial' };
  };

  const mapOptions = GAME_MAPS[formData.game_name] || GAME_MAPS.BGMI;

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal tfm-modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2 className="modal-title">
            {isEdit ? 'Edit Tournament & Roster' : 'Create New Tournament'}
          </h2>
          <button type="button" onClick={onClose} className="modal-close" aria-label="Close">
            ×
          </button>
        </div>

        {/* 4-Stage Navigation Bar */}
        <div className="tfm-stepper" role="tablist" aria-label="Tournament Setup Stages">
          {STAGES.map((st) => (
            <button
              key={st.id}
              type="button"
              role="tab"
              aria-selected={activeStage === st.id}
              onClick={() => setActiveStage(st.id)}
              className={`tfm-step-btn ${activeStage === st.id ? 'is-active' : ''}`}
            >
              <span className="tfm-step-num">{st.id}</span>
              <span className="tfm-step-meta">
                <span className="tfm-step-kicker">{st.kicker}</span>
                <span className="tfm-step-label">{st.label}</span>
              </span>
            </button>
          ))}
        </div>

        {loadingInit ? (
          <div className="flex items-center justify-center" style={{ padding: 56 }}>
            <div className="spinner-lg" aria-label="Loading tournament" />
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="tfm-form">
            <div className="tfm-scroll-body">
              {formError && <div className="tfm-error-banner">{formError}</div>}

              {isEdit && hasScoringStarted && (
                <div className="tfm-lock-banner">
                  <strong>Scoring Active:</strong> Game type, lobby size, team IDs, historical match results, and scores are locked to their slots. Bulk team renaming or bulk asset updates preserve all existing scores, Champion Rush progress, and OBS links.
                </div>
              )}

              {/* ============================================================
                  STAGE 1: TOURNAMENT CONFIGURATION
                 ============================================================ */}
              {activeStage === 1 && (
                <>
                  <div className="tfm-grid-2">
                    <div className="input-group">
                      <label className="input-label">Tournament Title *</label>
                      <input
                        type="text"
                        required
                        value={formData.tournament_name}
                        onChange={(e) => setFormData((p) => ({ ...p, tournament_name: e.target.value }))}
                        placeholder="e.g. Elite Championship"
                        className="input-field"
                      />
                    </div>

                    <div className="input-group">
                      <label className="input-label">Game</label>
                      <select
                        value={formData.game_name}
                        onChange={(e) => handleGameChange(e.target.value)}
                        className="input-field"
                        disabled={isEdit && hasScoringStarted}
                      >
                        <option value="BGMI">BGMI (Battlegrounds Mobile India)</option>
                        <option value="Free Fire">Free Fire MAX</option>
                      </select>
                    </div>
                  </div>

                  <div className="tfm-grid-3">
                    <div className="input-group">
                      <label className="input-label">Lobby Size (2–64)</label>
                      <div className="tfm-lobby-picker">
                        <select
                          value={LOBBY_PRESETS.includes(formData.total_teams) ? formData.total_teams : 'custom'}
                          onChange={(e) => {
                            if (e.target.value !== 'custom') {
                              resizeLobby(e.target.value);
                            }
                          }}
                          className="input-field"
                          disabled={isEdit && hasScoringStarted}
                        >
                          {LOBBY_PRESETS.map((n) => (
                            <option key={n} value={n}>{n} Teams</option>
                          ))}
                          {!LOBBY_PRESETS.includes(formData.total_teams) && (
                            <option value="custom">Custom ({formData.total_teams})</option>
                          )}
                        </select>
                        <input
                          type="number"
                          min="2"
                          max="64"
                          value={formData.total_teams}
                          onChange={(e) => resizeLobby(e.target.value)}
                          disabled={isEdit && hasScoringStarted}
                          className="input-field tfm-lobby-custom"
                          aria-label="Custom Lobby Size"
                        />
                      </div>
                    </div>

                    <div className="input-group">
                      <label className="input-label">Kill Point Value</label>
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={formData.kill_point_value}
                        onChange={(e) =>
                          setFormData((p) => ({
                            ...p,
                            kill_point_value: e.target.value === '' ? '' : Math.max(0, parseInt(e.target.value, 10) || 0),
                          }))
                        }
                        className="input-field"
                      />
                    </div>

                    <div className="input-group">
                      <label className="input-label">Overlay Theme</label>
                      <select
                        value={formData.template_id}
                        onChange={(e) => setFormData((p) => ({ ...p, template_id: e.target.value }))}
                        className="input-field"
                      >
                        <option value="">Default Esports HUD</option>
                        {templates.map((tmpl) => (
                          <option key={tmpl.id} value={tmpl.id}>
                            {tmpl.template_name}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className={isEdit ? 'tfm-grid-3' : 'tfm-grid-2'}>
                    {!isEdit && (
                      <div className="input-group">
                        <label className="input-label">Starting Match Number</label>
                        <input
                          type="number"
                          min="1"
                          value={formData.current_match_number}
                          onChange={(e) =>
                            setFormData((p) => ({
                              ...p,
                              current_match_number: Math.max(1, parseInt(e.target.value, 10) || 1),
                            }))
                          }
                          className="input-field"
                        />
                      </div>
                    )}

                    <div className="input-group">
                      <label className="input-label">{isEdit ? 'Current Map Name' : 'Starting Map Name'}</label>
                      <select
                        value={mapOptions.includes(formData.current_map_name) ? formData.current_map_name : mapOptions[0]}
                        onChange={(e) => setFormData((p) => ({ ...p, current_map_name: e.target.value }))}
                        className="input-field"
                      >
                        {mapOptions.map((m) => (
                          <option key={m} value={m}>{m}</option>
                        ))}
                      </select>
                    </div>

                    {isEdit && (
                      <>
                        <div className="input-group">
                          <label className="input-label">Match Label</label>
                          <input
                            type="text"
                            maxLength={80}
                            value={formData.match_label}
                            onChange={(e) => setFormData((p) => ({ ...p, match_label: e.target.value }))}
                            className="input-field"
                          />
                        </div>
                        <div className="input-group">
                          <label className="input-label">Stage Label</label>
                          <input
                            type="text"
                            maxLength={80}
                            value={formData.stage_label}
                            onChange={(e) => setFormData((p) => ({ ...p, stage_label: e.target.value }))}
                            className="input-field"
                          />
                        </div>
                      </>
                    )}
                  </div>

                  {/* Placement Points Matrix */}
                  <div>
                    <label className="input-label" style={{ display: 'block', marginBottom: 8 }}>
                      Placement Points Matrix (#1 to #{formData.placement_points.length})
                    </label>
                    <div className="tfm-points-grid">
                      {formData.placement_points.map((pts, idx) => (
                        <div key={idx} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                          <span style={{ fontSize: '0.68rem', fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                            #{idx + 1}
                          </span>
                          <input
                            type="number"
                            min="0"
                            value={pts}
                            onChange={(e) => handlePlacementPointChange(idx, e.target.value)}
                            className="input-field"
                            style={{ padding: '4px 6px', fontSize: '0.78rem', textAlign: 'center' }}
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Champion Rush Configuration */}
                  <div className={`tfm-cr-card ${formData.champion_rush_enabled ? 'is-enabled' : ''}`}>
                    <div className="tfm-cr-head">
                      <div className="tfm-cr-title-row">
                        <CrownIcon size={18} />
                        <span className="tfm-cr-title">Champion Rush Format</span>
                        <span className="tfm-cr-badge">
                          {formData.champion_rush_enabled ? 'CHAMPION RUSH' : 'NORMAL FORMAT'}
                        </span>
                      </div>
                      <button
                        type="button"
                        disabled={isEdit && hasChampionRushLock}
                        onClick={() =>
                          setFormData((p) => ({
                            ...p,
                            champion_rush_enabled: !p.champion_rush_enabled,
                            champion_rush_target: !p.champion_rush_enabled
                              ? (p.champion_rush_target || '100')
                              : p.champion_rush_target,
                          }))
                        }
                        className={`tfm-toggle-btn ${formData.champion_rush_enabled ? 'is-on' : ''}`}
                      >
                        <span className="tfm-toggle-dot" />
                        <span>Champion Rush: {formData.champion_rush_enabled ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>

                    <p className="tfm-cr-helper">
                      {formData.champion_rush_enabled
                        ? 'Teams that reach or exceed the target points permanently unlock Champion Rush (golden crown) and must win a subsequent match to be crowned Tournament Champion.'
                        : 'Standard points-based tournament format. Turn ON to enable a Champion Rush threshold where teams must reach target points and then win a subsequent match.'}
                    </p>

                    {isEdit && hasChampionRushLock && (
                      <div className="tfm-lock-banner" style={{ margin: 0 }}>
                        Champion Rush settings are locked because teams have already qualified or a tournament champion is confirmed. Use Reset All Points in the Control Panel to modify format rules.
                      </div>
                    )}

                    {formData.champion_rush_enabled && (
                      <div className="tfm-cr-target-row">
                        <div className="input-group" style={{ minWidth: 220, flex: '0 0 240px' }}>
                          <label className="input-label">Champion Rush Target Points *</label>
                          <input
                            type="number"
                            min="1"
                            step="1"
                            required
                            disabled={isEdit && hasChampionRushLock}
                            value={formData.champion_rush_target}
                            onChange={(e) => setFormData((p) => ({ ...p, champion_rush_target: e.target.value }))}
                            placeholder="e.g. 100"
                            className="input-field"
                          />
                        </div>
                        <span style={{ fontSize: '0.74rem', color: 'var(--text-muted)', paddingBottom: 8 }}>
                          Activation lasts permanently; same-match wins do not crown the tournament champion.
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Respawn / Recall Rules Configuration */}
                  <div className={`tfm-cr-card ${formData.respawn_enabled ? 'is-enabled' : ''}`}>
                    <div className="tfm-cr-head">
                      <div className="tfm-cr-title-row">
                        <span className="tfm-cr-title">Player Respawn / Recall Rules</span>
                        <span className="tfm-cr-badge">
                          {formData.respawn_enabled ? 'RESPAWN ALLOWED' : 'NO RESPAWN'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setFormData((p) => ({
                            ...p,
                            respawn_enabled: !p.respawn_enabled,
                          }))
                        }
                        className={`tfm-toggle-btn ${formData.respawn_enabled ? 'is-on' : ''}`}
                      >
                        <span className="tfm-toggle-dot" />
                        <span>Respawn / Recall: {formData.respawn_enabled ? 'ON' : 'OFF'}</span>
                      </button>
                    </div>
                    <p className="tfm-cr-helper">
                      {formData.respawn_enabled
                        ? 'Permits eliminated players on surviving teams to return via BGMI Recall Tower or Free Fire Revival while preserving prior kills and completed match history.'
                        : 'Disables individual player respawn/recall transitions during live matches (hardcore elimination rules).'}
                    </p>
                  </div>
                </>
              )}

              {/* ============================================================
                  STAGE 2: TEAM LIST (BULK PASTE + MANUAL CORRECTIONS)
                 ============================================================ */}
              {activeStage === 2 && (
                <div className="tfm-stage2-split">
                  <div className="tfm-bulk-card">
                    <div className="tfm-section-head">
                      <div>
                        <h3 className="tfm-section-title">Bulk Import Team Names</h3>
                        <p className="tfm-section-sub">
                          Paste your complete team list below. Preserves exact pasted order or assigns explicit slot numbers automatically.
                        </p>
                      </div>
                      <div className="tfm-format-chips">
                        <span className="tfm-format-chip">Plain Lines</span>
                        <span className="tfm-format-chip">1. Team</span>
                        <span className="tfm-format-chip">Slot 1: Team</span>
                        <span className="tfm-format-chip">Team 1 - Name</span>
                        <span className="tfm-format-chip">#01 Name</span>
                      </div>
                    </div>

                    <textarea
                      value={bulkTeamText}
                      onChange={(e) => setBulkTeamText(e.target.value)}
                      placeholder={`Indian Elite\nDemonsphere\nTeam Soul\nGodlike Esports\nEternal Zone\nNight Warriors\n...`}
                      className="tfm-bulk-textarea"
                      aria-label="Bulk Import Team Names"
                    />

                    <div className="tfm-bulk-actions">
                      <span className="tfm-detect-pill">
                        Detected Teams: <strong>{liveBulkPreview ? liveBulkPreview.totalDetected : 0}</strong> / Lobby Size: <strong>{formData.total_teams}</strong>
                      </span>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          onClick={() => {
                            setBulkTeamText('');
                            setImportFeedback(null);
                          }}
                          className="btn btn-ghost btn-sm"
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyBulkTeamImport(false)}
                          className="btn-esports"
                          style={{ padding: '7px 14px', fontSize: '0.8rem' }}
                        >
                          Import Team Names
                        </button>
                      </div>
                    </div>

                    {/* Parsing & Validation Feedback */}
                    {liveBulkPreview && (liveBulkPreview.isMoreThanLobby || liveBulkPreview.duplicateSlots.length > 0 || liveBulkPreview.invalidSlots.length > 0 || liveBulkPreview.duplicateNames.length > 0 || liveBulkPreview.isFewerThanLobby) && (
                      <div className="tfm-warn-box">
                        {liveBulkPreview.isMoreThanLobby && (
                          <div>
                            <strong>Lobby Size Warning:</strong> Pasted list targets up to slot #{liveBulkPreview.maxAssignedSlot} ({liveBulkPreview.totalDetected} teams), which exceeds the current {formData.total_teams}-team lobby.
                            {(!isEdit || !hasScoringStarted) && liveBulkPreview.effectiveRequiredLobby <= 64 && (
                              <div className="tfm-warn-actions">
                                <button
                                  type="button"
                                  onClick={() => handleApplyBulkTeamImport(true)}
                                  className="tfm-asset-btn"
                                  style={{ borderColor: 'rgba(245, 158, 11, 0.5)', color: '#fbbf24' }}
                                >
                                  Expand Lobby to {liveBulkPreview.effectiveRequiredLobby} Teams &amp; Import
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                        {liveBulkPreview.isFewerThanLobby && (
                          <div>
                            <strong>Fewer Teams Provided:</strong> {liveBulkPreview.unfilledSlots.length} slot(s) remain unfilled (#{liveBulkPreview.unfilledSlots.slice(0, 6).join(', #')}{liveBulkPreview.unfilledSlots.length > 6 ? '...' : ''}) and are highlighted on the right.
                          </div>
                        )}
                        {liveBulkPreview.duplicateSlots.length > 0 && (
                          <div>
                            <strong>Duplicate Slot Numbers:</strong>{' '}
                            {liveBulkPreview.duplicateSlots.map((d) => `Slot ${d.slot} ("${d.existingName}" vs "${d.incomingName}")`).join('; ')}.
                          </div>
                        )}
                        {liveBulkPreview.invalidSlots.length > 0 && (
                          <div>
                            <strong>Out-of-Range Slots:</strong>{' '}
                            {liveBulkPreview.invalidSlots.map((s) => `Slot ${s.slot} ("${s.name}")`).join('; ')} (supported: 1–64).
                          </div>
                        )}
                        {liveBulkPreview.duplicateNames.length > 0 && (
                          <div>
                            <strong>Duplicate Team Names:</strong>{' '}
                            {liveBulkPreview.duplicateNames.map((d) => `"${d.name}" (Slots ${d.slots.join(' & ')})`).join('; ')}.
                          </div>
                        )}
                      </div>
                    )}

                    {importFeedback && (
                      <div className={importFeedback.type === 'error' ? 'tfm-error-banner' : 'tfm-info-banner'}>
                        {importFeedback.message}
                      </div>
                    )}
                  </div>

                  {/* Quick Editable Roster Names & Tags Table */}
                  <div className="tfm-s2-roster-card">
                    <div className="tfm-section-head">
                      <div>
                        <h3 className="tfm-section-title">Roster Slots &amp; Short Names ({roster.length} Teams)</h3>
                        <span className="tfm-section-sub">Edit any team name or 4-character tag manually.</span>
                      </div>
                    </div>

                    <div className="tfm-s2-table-scroll">
                      <table className="tfm-roster-table">
                        <thead>
                          <tr>
                            <th style={{ width: 64 }}>Slot</th>
                            <th>Full Team Name</th>
                            <th style={{ width: 92 }}>Short Tag</th>
                          </tr>
                        </thead>
                        <tbody>
                          {roster.map((team, index) => (
                            <tr key={team.id || `s2-${team.slot}`} className={team.isUnfilledWarning ? 'is-unfilled' : ''}>
                              <td data-label="Slot">
                                <span className="tfm-slot-badge">#{String(team.slot).padStart(2, '0')}</span>
                              </td>
                              <td data-label="Team Name">
                                <input
                                  type="text"
                                  value={team.name}
                                  onChange={(e) => handleNameChange(index, e.target.value)}
                                  className="input-field tfm-team-name-input"
                                  placeholder={`Team ${team.slot}`}
                                />
                              </td>
                              <td data-label="Short Tag">
                                <input
                                  type="text"
                                  maxLength={4}
                                  value={team.tag}
                                  onChange={(e) => handleTagChange(index, e.target.value)}
                                  className="input-field tfm-team-tag-input"
                                  placeholder="TAG"
                                />
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {/* ============================================================
                  STAGE 3: TEAM ASSETS (SMART BULK UPLOAD + VERIFICATION)
                 ============================================================ */}
              {activeStage === 3 && (
                <>
                  {/* 3 Smart Drag-and-Drop Upload Zones */}
                  <div className="tfm-dropzones-grid">
                    <label
                      className={`tfm-dropzone is-primary ${dragOverZone === 'combined' ? 'is-dragover' : ''}`}
                      onDragOver={(e) => { e.preventDefault(); setDragOverZone('combined'); }}
                      onDragLeave={() => setDragOverZone(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverZone(null);
                        handleBulkFilesSelected(e.dataTransfer.files, 'combined');
                      }}
                    >
                      <span className="tfm-dropzone-title">Upload All Team Assets</span>
                      <span className="tfm-dropzone-sub">
                        Drop or select logos &amp; squad images together. Auto-categorizes &amp; matches by filename.
                      </span>
                      <span className="tfm-dropzone-hint">e.g. &quot;Indian Elite Logo.png&quot;, &quot;Indian Elite Image.webp&quot;</span>
                      <input
                        type="file"
                        multiple
                        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          handleBulkFilesSelected(e.target.files, 'combined');
                          e.target.value = '';
                        }}
                      />
                    </label>

                    <label
                      className={`tfm-dropzone ${dragOverZone === 'logo' ? 'is-dragover' : ''}`}
                      onDragOver={(e) => { e.preventDefault(); setDragOverZone('logo'); }}
                      onDragLeave={() => setDragOverZone(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverZone(null);
                        handleBulkFilesSelected(e.dataTransfer.files, 'logo');
                      }}
                    >
                      <span className="tfm-dropzone-title">Bulk Team Logos</span>
                      <span className="tfm-dropzone-sub">
                        Drop or select multiple team logos at once.
                      </span>
                      <span className="tfm-dropzone-hint">PNG, JPG, JPEG, WEBP (max 3MB)</span>
                      <input
                        type="file"
                        multiple
                        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          handleBulkFilesSelected(e.target.files, 'logo');
                          e.target.value = '';
                        }}
                      />
                    </label>

                    <label
                      className={`tfm-dropzone ${dragOverZone === 'image' ? 'is-dragover' : ''}`}
                      onDragOver={(e) => { e.preventDefault(); setDragOverZone('image'); }}
                      onDragLeave={() => setDragOverZone(null)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setDragOverZone(null);
                        handleBulkFilesSelected(e.dataTransfer.files, 'image');
                      }}
                    >
                      <span className="tfm-dropzone-title">Bulk Team Images</span>
                      <span className="tfm-dropzone-sub">
                        Drop or select multiple squad photos at once.
                      </span>
                      <span className="tfm-dropzone-hint">PNG, JPG, JPEG, WEBP (max 3MB)</span>
                      <input
                        type="file"
                        multiple
                        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                        style={{ display: 'none' }}
                        onChange={(e) => {
                          handleBulkFilesSelected(e.target.files, 'image');
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>

                  {/* Matching Summary Strip */}
                  <div className="tfm-summary-strip">
                    <div className="tfm-sum-pill">
                      <span className="tfm-sum-lbl">Total Teams</span>
                      <span className="tfm-sum-val">{verificationSummary.totalTeams}</span>
                    </div>
                    <div className={`tfm-sum-pill ${verificationSummary.matchedLogos === verificationSummary.totalTeams ? 'is-ok' : ''}`}>
                      <span className="tfm-sum-lbl">Matched Logos</span>
                      <span className="tfm-sum-val">{verificationSummary.matchedLogos}/{verificationSummary.totalTeams}</span>
                    </div>
                    <div className={`tfm-sum-pill ${verificationSummary.matchedImages === verificationSummary.totalTeams ? 'is-ok' : ''}`}>
                      <span className="tfm-sum-lbl">Matched Images</span>
                      <span className="tfm-sum-val">{verificationSummary.matchedImages}/{verificationSummary.totalTeams}</span>
                    </div>
                    <div className={`tfm-sum-pill ${verificationSummary.totalMissing > 0 ? 'is-warn' : 'is-ok'}`}>
                      <span className="tfm-sum-lbl">Missing Assets</span>
                      <span className="tfm-sum-val">{verificationSummary.totalMissing}</span>
                    </div>
                    <div className={`tfm-sum-pill ${verificationSummary.unassignedCount > 0 ? 'is-warn' : ''}`}>
                      <span className="tfm-sum-lbl">Unassigned</span>
                      <span className="tfm-sum-val">{verificationSummary.unassignedCount}</span>
                    </div>
                    <div className={`tfm-sum-pill ${verificationSummary.conflictCount > 0 ? 'is-danger' : ''}`}>
                      <span className="tfm-sum-lbl">Conflicts</span>
                      <span className="tfm-sum-val">{verificationSummary.conflictCount}</span>
                    </div>
                  </div>

                  {/* Pending Bulk Replacement Confirmation */}
                  {pendingReplacements.length > 0 && (
                    <div className="tfm-issue-panel">
                      <div className="tfm-section-head">
                        <div>
                          <h4 className="tfm-section-title" style={{ color: '#fbbf24' }}>
                            Confirm Replacing Existing Assets ({pendingReplacements.length})
                          </h4>
                          <p className="tfm-section-sub">
                            These matched files correspond to teams that already have an assigned or saved asset.
                          </p>
                        </div>
                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            type="button"
                            onClick={() => handleBulkConfirmReplacements(false)}
                            className="tfm-asset-btn"
                          >
                            Keep Existing &amp; Discard All
                          </button>
                          <button
                            type="button"
                            onClick={() => handleBulkConfirmReplacements(true)}
                            className="btn-esports"
                            style={{ padding: '5px 12px', fontSize: '0.74rem' }}
                          >
                            Replace All ({pendingReplacements.length})
                          </button>
                        </div>
                      </div>

                      {pendingReplacements.map((rep) => (
                        <div key={rep.id} className="tfm-cand-item" style={{ justifyContent: 'space-between' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                            <img src={rep.previewUrl} alt={rep.filename} className="tfm-asset-thumb" />
                            <div>
                              <div style={{ fontSize: '0.8rem', fontWeight: 700 }}>
                                #{String(rep.slot).padStart(2, '0')} {rep.teamName} — {rep.category === 'logo' ? 'Team Logo' : 'Team Image'}
                              </div>
                              <div style={{ fontSize: '0.72rem', color: 'var(--text-secondary)' }}>
                                Incoming: {rep.filename}
                              </div>
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 6 }}>
                            <button
                              type="button"
                              onClick={() => handleConfirmSingleReplacement(rep.id, true)}
                              className="tfm-asset-btn"
                              style={{ color: '#34d399', borderColor: 'rgba(16, 185, 129, 0.4)' }}
                            >
                              Replace
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmSingleReplacement(rep.id, false)}
                              className="tfm-asset-btn is-remove"
                            >
                              Keep Existing
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Conflict Resolution Panel */}
                  {assetConflicts.length > 0 && (
                    <div className="tfm-issue-panel is-danger">
                      <div className="tfm-section-head">
                        <div>
                          <h4 className="tfm-section-title" style={{ color: '#f87171' }}>
                            Conflicting File Matches ({assetConflicts.length})
                          </h4>
                          <p className="tfm-section-sub">
                            Multiple files matched the same team asset. Choose which file to keep or discard the conflict.
                          </p>
                        </div>
                      </div>

                      {assetConflicts.map((conf) => (
                        <div key={conf.id} className="tfm-conflict-card">
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                            <strong style={{ fontSize: '0.82rem' }}>
                              Slot #{String(conf.slot).padStart(2, '0')} • {conf.teamName} ({conf.category === 'logo' ? 'Team Logo' : 'Team Image'})
                            </strong>
                            <button
                              type="button"
                              onClick={() => handleResolveConflict(conf.id, null)}
                              className="tfm-asset-btn is-remove"
                            >
                              Discard All
                            </button>
                          </div>
                          <div className="tfm-conflict-cands">
                            {conf.candidates.map((cand) => (
                              <div key={cand.id} className="tfm-cand-item">
                                <img src={cand.previewUrl} alt={cand.filename} className="tfm-asset-thumb" />
                                <div style={{ fontSize: '0.74rem' }}>
                                  <div style={{ fontWeight: 600 }}>{cand.filename}</div>
                                  <button
                                    type="button"
                                    onClick={() => handleResolveConflict(conf.id, cand.id)}
                                    className="tfm-asset-btn"
                                    style={{ marginTop: 4, color: '#34d399', borderColor: 'rgba(16, 185, 129, 0.45)' }}
                                  >
                                    Use This File
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Unassigned & Invalid Assets Section (Only shown when needed) */}
                  {(unassignedAssets.length > 0 || invalidUploadFiles.length > 0) && (
                    <div className="tfm-issue-panel">
                      <div className="tfm-section-head">
                        <div>
                          <h4 className="tfm-section-title">
                            Unassigned &amp; Invalid Files ({unassignedAssets.length + invalidUploadFiles.length})
                          </h4>
                          <p className="tfm-section-sub">
                            Assign unrecognized files manually to a team &amp; category, or remove them. Unassigned files will not be uploaded.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            unassignedAssets.forEach((u) => revokeTrackedUrl(u.previewUrl));
                            setUnassignedAssets([]);
                            setInvalidUploadFiles([]);
                          }}
                          className="tfm-asset-btn is-remove"
                        >
                          Clear All Unassigned
                        </button>
                      </div>

                      <div className="tfm-unassigned-list">
                        {invalidUploadFiles.map((inv) => (
                          <div key={inv.id} className="tfm-unassigned-row" style={{ borderColor: 'rgba(239, 68, 68, 0.45)' }}>
                            <span className="tfm-status-badge is-conflict">Invalid</span>
                            <div>
                              <div style={{ fontSize: '0.78rem', fontWeight: 700 }}>{inv.filename}</div>
                              <div style={{ fontSize: '0.7rem', color: '#fca5a5' }}>{inv.reason}</div>
                            </div>
                            <span />
                            <span />
                            <button
                              type="button"
                              onClick={() => setInvalidUploadFiles((p) => p.filter((x) => x.id !== inv.id))}
                              className="tfm-asset-btn is-remove"
                            >
                              Remove
                            </button>
                          </div>
                        ))}

                        {unassignedAssets.map((item) => (
                          <div key={item.id} className="tfm-unassigned-row">
                            <button
                              type="button"
                              className="tfm-thumb-btn"
                              onClick={() => setLightboxAsset({ url: item.previewUrl, title: item.filename })}
                              title="Click to enlarge"
                            >
                              <img src={item.previewUrl} alt={item.filename} className="tfm-asset-thumb" />
                            </button>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: '0.78rem', fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                {item.filename}
                              </div>
                              <div style={{ fontSize: '0.68rem', color: 'var(--text-secondary)' }}>
                                {item.fileType || 'image'} • {item.reason}
                              </div>
                            </div>
                            <select
                              value={item.selectedSlot}
                              onChange={(e) => handleUpdateUnassigned(item.id, 'selectedSlot', e.target.value)}
                              className="input-field"
                              style={{ padding: '5px 8px', fontSize: '0.75rem' }}
                              aria-label="Select Team"
                            >
                              <option value="">Select Team...</option>
                              {roster.map((t) => (
                                <option key={t.slot} value={String(t.slot)}>
                                  #{String(t.slot).padStart(2, '0')} {t.name}
                                </option>
                              ))}
                            </select>
                            <select
                              value={item.selectedCategory}
                              onChange={(e) => handleUpdateUnassigned(item.id, 'selectedCategory', e.target.value)}
                              className="input-field"
                              style={{ padding: '5px 8px', fontSize: '0.75rem' }}
                              aria-label="Select Asset Category"
                            >
                              <option value="logo">Team Logo</option>
                              <option value="image">Team Image</option>
                            </select>
                            <div style={{ display: 'flex', gap: 6 }}>
                              <button
                                type="button"
                                disabled={!item.selectedSlot}
                                onClick={() => handleAssignUnassigned(item.id)}
                                className="tfm-asset-btn"
                                style={{
                                  color: item.selectedSlot ? '#34d399' : undefined,
                                  borderColor: item.selectedSlot ? 'rgba(16, 185, 129, 0.45)' : undefined,
                                }}
                              >
                                Assign
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRemoveUnassigned(item.id)}
                                className="tfm-asset-btn is-remove"
                              >
                                Remove
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Roster Verification Table */}
                  <div className="tfm-table-wrap">
                    <table className="tfm-roster-table">
                      <thead>
                        <tr>
                          <th style={{ width: 58 }}>Slot</th>
                          <th>Team Name</th>
                          <th style={{ width: 80 }}>Tag</th>
                          <th>Team Logo</th>
                          <th>Team Image</th>
                          <th style={{ width: 132 }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {roster.map((team, index) => {
                          const logoSrc = getTeamLogoSrc(team);
                          const imageSrc = getTeamImageSrc(team);
                          const status = getTeamRowStatus(team);

                          return (
                            <tr key={team.id || `s3-${team.slot}`} className={team.isUnfilledWarning ? 'is-unfilled' : ''}>
                              <td data-label="Slot">
                                <span className="tfm-slot-badge">#{String(team.slot).padStart(2, '0')}</span>
                              </td>
                              <td data-label="Team Name">
                                <input
                                  type="text"
                                  value={team.name}
                                  onChange={(e) => handleNameChange(index, e.target.value)}
                                  className="input-field tfm-team-name-input"
                                />
                              </td>
                              <td data-label="Tag">
                                <input
                                  type="text"
                                  maxLength={4}
                                  value={team.tag}
                                  onChange={(e) => handleTagChange(index, e.target.value)}
                                  className="input-field tfm-team-tag-input"
                                />
                              </td>
                              <td data-label="Team Logo">
                                <div className="tfm-asset-cell">
                                  {logoSrc ? (
                                    <>
                                      <button
                                        type="button"
                                        className="tfm-thumb-btn"
                                        onClick={() => setLightboxAsset({ url: logoSrc, title: `${team.name} — Logo` })}
                                        title="Click to preview logo"
                                      >
                                        <img src={logoSrc} alt={`${team.name} Logo`} className="tfm-asset-thumb" />
                                      </button>
                                      <label className="tfm-asset-btn">
                                        Replace
                                        <input
                                          type="file"
                                          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                                          style={{ display: 'none' }}
                                          onChange={(e) => {
                                            if (e.target.files?.[0]) handleIndividualAssetChange(index, 'logo', e.target.files[0]);
                                            e.target.value = '';
                                          }}
                                        />
                                      </label>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveAsset(index, 'logo')}
                                        className="tfm-asset-btn is-remove"
                                      >
                                        Remove
                                      </button>
                                    </>
                                  ) : (
                                    <label className="tfm-asset-btn is-upload">
                                      + Upload Logo
                                      <input
                                        type="file"
                                        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                                        style={{ display: 'none' }}
                                        onChange={(e) => {
                                          if (e.target.files?.[0]) handleIndividualAssetChange(index, 'logo', e.target.files[0]);
                                          e.target.value = '';
                                        }}
                                      />
                                    </label>
                                  )}
                                </div>
                              </td>
                              <td data-label="Team Image">
                                <div className="tfm-asset-cell">
                                  {imageSrc ? (
                                    <>
                                      <button
                                        type="button"
                                        className="tfm-thumb-btn"
                                        onClick={() => setLightboxAsset({ url: imageSrc, title: `${team.name} — Squad Image` })}
                                        title="Click to preview team image"
                                      >
                                        <img src={imageSrc} alt={`${team.name} Squad`} className="tfm-asset-thumb is-portrait" />
                                      </button>
                                      <label className="tfm-asset-btn">
                                        Replace
                                        <input
                                          type="file"
                                          accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                                          style={{ display: 'none' }}
                                          onChange={(e) => {
                                            if (e.target.files?.[0]) handleIndividualAssetChange(index, 'image', e.target.files[0]);
                                            e.target.value = '';
                                          }}
                                        />
                                      </label>
                                      <button
                                        type="button"
                                        onClick={() => handleRemoveAsset(index, 'image')}
                                        className="tfm-asset-btn is-remove"
                                      >
                                        Remove
                                      </button>
                                    </>
                                  ) : (
                                    <label className="tfm-asset-btn is-upload">
                                      + Upload Image
                                      <input
                                        type="file"
                                        accept=".png,.jpg,.jpeg,.webp,image/png,image/jpeg,image/webp"
                                        style={{ display: 'none' }}
                                        onChange={(e) => {
                                          if (e.target.files?.[0]) handleIndividualAssetChange(index, 'image', e.target.files[0]);
                                          e.target.value = '';
                                        }}
                                      />
                                    </label>
                                  )}
                                </div>
                              </td>
                              <td data-label="Status">
                                <span className={`tfm-status-badge ${status.cls}`}>{status.label}</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}

              {/* ============================================================
                  STAGE 4: REVIEW & CREATE / SAVE
                 ============================================================ */}
              {activeStage === 4 && (
                <>
                  <div className="tfm-review-grid">
                    <div className="tfm-review-card">
                      <span className="tfm-review-lbl">Tournament</span>
                      <span className="tfm-review-val">{formData.tournament_name || 'Untitled Tournament'}</span>
                      <span className="tfm-section-sub">
                        {formData.game_name === 'Free Fire' ? 'Free Fire MAX' : formData.game_name} • {formData.total_teams} Teams
                      </span>
                    </div>

                    <div className="tfm-review-card">
                      <span className="tfm-review-lbl">Format &amp; Scoring</span>
                      <span className="tfm-review-val">
                        {formData.champion_rush_enabled
                          ? `Champion Rush (${formData.champion_rush_target || '?'} PTS)`
                          : 'Normal Format'}
                      </span>
                      <span className="tfm-section-sub">
                        Kill Pt: {formData.kill_point_value || 0} • #1 Place: {formData.placement_points[0] ?? 0} PTS
                      </span>
                    </div>

                    <div className="tfm-review-card">
                      <span className="tfm-review-lbl">Roster Assets</span>
                      <span className="tfm-review-val">
                        Logos: {verificationSummary.matchedLogos}/{verificationSummary.totalTeams} • Images: {verificationSummary.matchedImages}/{verificationSummary.totalTeams}
                      </span>
                      <span className="tfm-section-sub">
                        Missing: {verificationSummary.totalMissing} • Conflicts: {verificationSummary.conflictCount}
                      </span>
                    </div>
                  </div>

                  {verificationSummary.conflictCount > 0 && (
                    <div className="tfm-error-banner">
                      You have {verificationSummary.conflictCount} unresolved asset conflict(s).{' '}
                      <button
                        type="button"
                        onClick={() => setActiveStage(3)}
                        className="tfm-asset-btn"
                        style={{ marginLeft: 6 }}
                      >
                        Resolve in Stage 3
                      </button>
                    </div>
                  )}

                  {verificationSummary.totalMissing > 0 && (
                    <div className="tfm-warn-box">
                      <div>
                        <strong>Optional Missing Assets Notice:</strong> {verificationSummary.missingLogos} team(s) are missing a logo and {verificationSummary.missingImages} team(s) are missing a squad image. Broadcast animations will gracefully use fallbacks where images are absent.
                      </div>
                      <label className="tfm-confirm-check">
                        <input
                          type="checkbox"
                          checked={confirmMissingAssets}
                          onChange={(e) => setConfirmMissingAssets(e.target.checked)}
                        />
                        <span>I understand optional team logos/images are missing and want to proceed.</span>
                      </label>
                    </div>
                  )}

                  <div className="tfm-table-wrap">
                    <table className="tfm-roster-table">
                      <thead>
                        <tr>
                          <th style={{ width: 58 }}>Slot</th>
                          <th>Team Name</th>
                          <th style={{ width: 76 }}>Tag</th>
                          <th>Logo</th>
                          <th>Squad Image</th>
                          <th style={{ width: 132 }}>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {roster.map((team) => {
                          const logoSrc = getTeamLogoSrc(team);
                          const imageSrc = getTeamImageSrc(team);
                          const status = getTeamRowStatus(team);
                          return (
                            <tr key={team.id || `s4-${team.slot}`}>
                              <td data-label="Slot">
                                <span className="tfm-slot-badge">#{String(team.slot).padStart(2, '0')}</span>
                              </td>
                              <td data-label="Team Name">{team.name}</td>
                              <td data-label="Tag">
                                <span style={{ fontFamily: 'var(--font-mono)', fontWeight: 700 }}>{team.tag}</span>
                              </td>
                              <td data-label="Logo">
                                {logoSrc ? (
                                  <button
                                    type="button"
                                    className="tfm-thumb-btn"
                                    onClick={() => setLightboxAsset({ url: logoSrc, title: `${team.name} — Logo` })}
                                  >
                                    <img src={logoSrc} alt={`${team.name} Logo`} className="tfm-asset-thumb" />
                                  </button>
                                ) : (
                                  <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Missing</span>
                                )}
                              </td>
                              <td data-label="Squad Image">
                                {imageSrc ? (
                                  <button
                                    type="button"
                                    className="tfm-thumb-btn"
                                    onClick={() => setLightboxAsset({ url: imageSrc, title: `${team.name} — Squad Image` })}
                                  >
                                    <img src={imageSrc} alt={`${team.name} Squad`} className="tfm-asset-thumb is-portrait" />
                                  </button>
                                ) : (
                                  <span style={{ color: 'var(--text-muted)', fontSize: '0.72rem' }}>Missing</span>
                                )}
                              </td>
                              <td data-label="Status">
                                <span className={`tfm-status-badge ${status.cls}`}>{status.label}</span>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>

            {/* Sticky Modal Footer */}
            <div className="tfm-footer">
              <div className="tfm-footer-group">
                <button type="button" onClick={onClose} disabled={saving} className="btn btn-ghost">
                  Cancel
                </button>
                {activeStage > 1 && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setActiveStage((s) => Math.max(1, s - 1))}
                    className="btn btn-ghost"
                  >
                    ← Back
                  </button>
                )}
              </div>

              <div className="tfm-footer-group">
                {activeStage < 4 && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setActiveStage((s) => Math.min(4, s + 1))}
                    className="btn-esports btn-esports-secondary"
                    style={{ padding: '8px 16px', fontSize: '0.82rem' }}
                  >
                    Next: {STAGES[activeStage].label} →
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="btn btn-primary"
                >
                  {saving
                    ? `Uploading${uploadProgress > 0 ? ` (${uploadProgress}%)` : '...'} `
                    : isEdit
                      ? 'Save Tournament Changes'
                      : 'Create Tournament'}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Enlarged Asset Preview Lightbox */}
        {lightboxAsset && (
          <div className="tfm-lightbox-backdrop" onClick={() => setLightboxAsset(null)}>
            <div className="tfm-lightbox-card" onClick={(e) => e.stopPropagation()}>
              <div className="tfm-lightbox-head">
                <span>{lightboxAsset.title}</span>
                <button type="button" onClick={() => setLightboxAsset(null)} className="modal-close">
                  ×
                </button>
              </div>
              <div className="tfm-lightbox-body">
                <img src={lightboxAsset.url} alt={lightboxAsset.title} />
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default TournamentFormModal;
