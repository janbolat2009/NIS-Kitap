// «NIS-пен бірге оқиық» — API calls. Every write is checked again by the server.
import { get, post } from '@/services/api';

export const loadProgram = () => get('birge/program');
export const loadMine = () => get('birge/me');
export const setBirgeStatus = (bookId, status) => post('birge/status', { bookId, status });

// staff
export const loadStaffData = () => get('admin/birge/data');
export const loadBirgeAudit = () => get('admin/birge/audit');
export const birgeLoan = (uid, bookId, action, note = '') => post('admin/birge/loan', { uid, bookId, action, note });
export const fixBirgeRecord = (id, data) => post(`admin/birge/records/${encodeURIComponent(id)}/fix`, data);
export const saveBirgeBook = (data) => post('admin/birge/books', data);
export const importOfficialProgram = (apply) => post('admin/birge/import-official', { apply });
export const saveBirgeProject = (data) => post('admin/birge/project', data);
