import React, { useState, useEffect } from 'react';
import { useParams } from 'react-router-dom';
import { io } from 'socket.io-client';
import { overlayApi } from '../api/client';
import { SOCKET_URL } from '../utils/config';
import OverallStandingsBoard from '../components/OverallStandingsBoard';

const OverlayStandingsPage = () => {
  const { streamKey } = useParams();
  const [tournament, setTournament] = useState(null);
  const [template, setTemplate] = useState(null);
  const [organization, setOrganization] = useState(null);
  const [standings, setStandings] = useState([]);
  const [matchesBreakdown, setMatchesBreakdown] = useState([]);

  useEffect(() => {
    if (!streamKey) return;
    const loadOverlay = () => {
      overlayApi.get(streamKey).then((res) => {
        if (res.data?.tournament) setTournament(res.data.tournament);
        if (res.data?.template) setTemplate(res.data.template);
        if (res.data?.organization) setOrganization(res.data.organization);
        if (res.data?.overallStandings) setStandings(res.data.overallStandings);
        if (res.data?.matchesBreakdown) setMatchesBreakdown(res.data.matchesBreakdown);
      });
    };

    loadOverlay();

    const socket = io(SOCKET_URL, { transports: ['polling', 'websocket'] });
    socket.on('connect', () => socket.emit('join_match', { streamKey }));
    socket.on('match_updated', (data) => {
      if (data?.tournament) setTournament((prev) => ({ ...(prev || {}), ...data.tournament }));
      if (data?.overallStandings) setStandings(data.overallStandings);
    });
    socket.on('overall_board_toggled', (data) => {
      if (data?.overallStandings?.length) setStandings(data.overallStandings);
    });
    socket.on('tournament_points_reset', (data) => {
      if (data?.tournament) setTournament((prev) => ({ ...(prev || {}), ...data.tournament }));
      if (data?.overallStandings) setStandings(data.overallStandings);
    });
    socket.on('tournament_completed', (data) => {
      if (data?.tournament) setTournament((prev) => ({ ...(prev || {}), ...data.tournament }));
      if (data?.overallStandings) setStandings(data.overallStandings);
    });
    socket.on('tournament_updated', () => {
      loadOverlay();
    });
    return () => socket.disconnect();
  }, [streamKey]);

  return (
    <OverallStandingsBoard
      tournament={tournament}
      template={template}
      organization={organization}
      standings={standings}
      matchesBreakdown={matchesBreakdown}
      visible={true}
      isLiveObs={true}
    />
  );
};

export default OverlayStandingsPage;
