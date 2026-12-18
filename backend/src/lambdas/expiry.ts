import { DispatchService } from '../modules/dispatch/dispatch.service';

const dispatch = new DispatchService();

export async function handler() {
  const result = await dispatch.expireDue();
  console.info('Processed due reservations', result);
  return result;
}
