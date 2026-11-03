import { z } from 'zod';

export const RESERVED_TENANT_CODES = new Set([
  'admin', 'administrator', 'root', 'system', 'support', 'help', 'api', 'www',
  'app', 'login', 'signup', 'test', 'demo', 'staff', 'teacher', 'student',
  'toinowa', 'null', 'undefined',
]);

export const tenantCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{2,31}$/, '所属コードは3〜32文字の半角英数字とハイフンで入力してください');
