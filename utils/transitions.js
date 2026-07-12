const ISSUE_TRANSITIONS = {
  Reported: ['Assigned'],
  Assigned: ['InspectionStarted'],
  InspectionStarted: ['MaintenanceInProgress', 'WaitingForParts'],
  MaintenanceInProgress: ['Resolved', 'WaitingForParts'],
  WaitingForParts: ['MaintenanceInProgress'],
  Resolved: ['Closed', 'Reopened'],
  Closed: ['Reopened'],
  Reopened: ['Assigned'],
};

const ASSET_TRANSITIONS = {
  Operational: ['IssueReported'],
  IssueReported: ['UnderInspection'],
  UnderInspection: ['UnderMaintenance', 'OutOfService'],
  UnderMaintenance: ['Operational', 'OutOfService'],
  OutOfService: ['UnderMaintenance', 'Retired'],
  Retired: [], // Terminal state
};

const canTransition = (currentStatus, nextStatus, transitionMap) => {
  if (!transitionMap || !transitionMap[currentStatus]) {
    return false;
  }
  return transitionMap[currentStatus].includes(nextStatus);
};

module.exports = {
  ISSUE_TRANSITIONS,
  ASSET_TRANSITIONS,
  canTransition,
};
