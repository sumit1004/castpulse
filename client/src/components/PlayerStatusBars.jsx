import React from 'react';
import { getTeamPlayerStatuses, PLAYER_STATUS } from '../utils/playerStatus';

/**
 * Unified 4-player status indicator bar renderer shared identically by both
 * the Leaderboard and Top-4 Squads overlays (and Template Builder previews).
 *
 * Status -> CSS mapping:
 * - ALIVE:      .is-alive (uses existing theme --ov-alive color)
 * - KNOCKED:    .is-knocked (distinct yellow)
 * - ELIMINATED: .is-eliminated.is-dead (distinct red)
 */
const PlayerStatusBars = ({ team, barStyle = undefined, className = '' }) => {
  const statuses = getTeamPlayerStatuses(team);

  return (
    <div className={`ov-alive-bars ${className}`.trim()} aria-label="Squad player statuses">
      {statuses.map((status, idx) => {
        const playerIdx = idx + 1;
        const statusCls =
          status === PLAYER_STATUS.KNOCKED
            ? 'is-knocked'
            : status === PLAYER_STATUS.ELIMINATED
              ? 'is-eliminated is-dead'
              : 'is-alive';

        return (
          <span
            key={playerIdx}
            data-player={playerIdx}
            data-status={status}
            aria-label={`Player ${playerIdx}: ${status}`}
            title={`P${playerIdx}: ${status}`}
            className={`ov-alive-bar ${statusCls}`}
            style={barStyle}
          />
        );
      })}
    </div>
  );
};

export default PlayerStatusBars;
