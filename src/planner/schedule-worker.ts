import type { ScheduleRequest } from '../shared/planning';
import { buildSchedules } from './schedule';

self.addEventListener('message', (event: MessageEvent<ScheduleRequest>) => {
  self.postMessage(buildSchedules(event.data));
});
