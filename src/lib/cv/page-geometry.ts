export const CV_PAGE_WIDTH_MM = 210;
export const CV_PAGE_HEIGHT_MM = 297;
/** 1 inch margins on A4. */
export const CV_PAGE_PADDING_MM = 25.4;
export const CV_PAGE_CONTENT_HEIGHT_MM =
  CV_PAGE_HEIGHT_MM - CV_PAGE_PADDING_MM * 2;

/** Resume body font. Calibri on Windows; Carlito/Liberation Sans elsewhere. */
export const CV_FONT_FAMILY =
  'Calibri, Carlito, "Liberation Sans", "Segoe UI", sans-serif';

/**
 * Turn off fi/fl/ft ligatures. Firefox print-to-PDF draws them correctly
 * but the copied text layer often becomes "Del�" instead of "Delft".
 */
export const CV_DISABLE_LIGATURES_STYLE = {
  fontVariantLigatures: "none" as const,
  fontFeatureSettings: '"liga" 0, "clig" 0, "dlig" 0, "hlig" 0, "calt" 0',
};

export const CV_DISABLE_LIGATURES_CSS = `
  font-variant-ligatures: none;
  font-feature-settings: "liga" 0, "clig" 0, "dlig" 0, "hlig" 0, "calt" 0;
`;

export const CV_BODY_FONT_SIZE_PT = 11;
export const CV_SMALL_FONT_SIZE_PT = 9;
/** Experience section headings (Work Experience, Education, …). */
export const CV_CATEGORY_FONT_SIZE_PT = 12;
export const CV_LINE_HEIGHT = 1.3;

export const CATEGORY_LABELS_FOR_CV: Record<string, string> = {
  work: "Work Experience",
  education: "Education",
  volunteer: "Volunteering",
  extracurriculars: "Extracurriculars",
  events: "Events",
  research: "Research",
  projects: "Projects",
};
