export const GT_PINK = '#ff87c3';
export const GT_BLUE = '#58b4ff';

export function gtAtlasNavigation(map) {
  const active = Boolean(map?.connected && map.route?.length > 1);
  const mission = active && map.missionActive === true;
  return { active, mission, color: mission ? GT_PINK : GT_BLUE,
    label: !active ? 'Free drive' : mission ? 'Mission route' : 'Navigation' };
}
