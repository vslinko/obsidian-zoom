import {
  getIndentPrefixLength,
  getLeadingIndentColumns,
} from "../calculateIndentPrefix";

test("getLeadingIndentColumns returns 0 for unindented lines", () => {
  expect(getLeadingIndentColumns("- item", 4)).toBe(0);
  expect(getLeadingIndentColumns("# heading", 4)).toBe(0);
  expect(getLeadingIndentColumns("", 4)).toBe(0);
});

test("getLeadingIndentColumns counts tabs using tabSize", () => {
  expect(getLeadingIndentColumns("\t- item", 4)).toBe(4);
  expect(getLeadingIndentColumns("\t\t- item", 4)).toBe(8);
  expect(getLeadingIndentColumns("\t\t- item", 2)).toBe(4);
});

test("getLeadingIndentColumns counts spaces and mixed tabs/spaces", () => {
  expect(getLeadingIndentColumns("    - item", 4)).toBe(4);
  expect(getLeadingIndentColumns("  \t- item", 4)).toBe(4);
  expect(getLeadingIndentColumns("    \t- item", 4)).toBe(8);
});

test("getIndentPrefixLength removes up to maxColumns of tabs or spaces", () => {
  expect(getIndentPrefixLength("\t\t- root", 8, 4)).toBe(2);
  expect(getIndentPrefixLength("\t\t\t- child", 8, 4)).toBe(2);
  expect(getIndentPrefixLength("\t- shallower", 8, 4)).toBe(1);
  expect(getIndentPrefixLength("", 8, 4)).toBe(0);
  expect(getIndentPrefixLength("      - child", 4, 4)).toBe(4);
  expect(getIndentPrefixLength("  - shallower", 4, 4)).toBe(2);
});

test("getIndentPrefixLength does not overshoot maxColumns on tabs", () => {
  expect(getIndentPrefixLength("\t- item", 2, 4)).toBe(0);
  expect(getIndentPrefixLength("  \t- item", 3, 4)).toBe(2);
});
