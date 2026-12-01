import { describe, expect, it } from 'vitest';
import { validLoginId, validNickname, validPassword } from '../src/api.js';

// 서버(packages/server/src/auth.ts)와 같은 규칙인지 확인. 서버 규칙을 바꾸면 여기도 함께 바꾼다.
describe('가입 입력 검사 (서버 규칙과 동일)', () => {
  it('아이디: 영문·숫자·밑줄 3~20자', () => {
    for (const ok of ['abc', 'tester_a', 'A1_', 'a'.repeat(20)]) expect(validLoginId(ok)).toBe(true);
    for (const bad of ['', 'ab', 'a'.repeat(21), 'a!b', '한글아이디', 'a b']) expect(validLoginId(bad)).toBe(false);
  });
  it('비밀번호: 8~128자', () => {
    expect(validPassword('1234567')).toBe(false);
    expect(validPassword('12345678')).toBe(true);
    expect(validPassword('x'.repeat(128))).toBe(true);
    expect(validPassword('x'.repeat(129))).toBe(false);
  });
  it('닉네임: 앞뒤 공백 제외 1~12자, 제어문자·<> 금지', () => {
    expect(validNickname('방총왕')).toBe(true);
    expect(validNickname('가'.repeat(12))).toBe(true);
    expect(validNickname('가'.repeat(13))).toBe(false);
    expect(validNickname('   ')).toBe(false);
    expect(validNickname('<b>')).toBe(false);
  });
});
