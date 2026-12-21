/**
 * KumoFumi Form Templates Library
 * Cleared for structured college & custom templates.
 */

export const TEMPLATE_CATEGORIES = [
  { id: "all", label: "All Templates", icon: "" },
];

export const FORM_TEMPLATES = [];

/**
 * Creates a clean, deep-cloned instance of a template with fresh unique IDs
 * @param {object} template
 * @returns {{ design: object, fields: array }}
 */
export function instantiateTemplate(template) {
  if (!template) throw new Error("Template is required");

  const design = JSON.parse(JSON.stringify(template.design || {}));
  design.formTitle = template.design?.formTitle || template.title || "Untitled Form";
  design.formDescription = template.design?.formDescription || template.summary || "";
  design.themeColor = template.design?.themeColor || template.color || "#2563eb";

  const now = Date.now();
  const fields = (template.fields || []).map((f, idx) => {
    const clone = JSON.parse(JSON.stringify(f));
    clone.id = `field_${now}_${idx}_${Math.random().toString(36).substring(2, 6)}`;
    return clone;
  });

  return { design, fields };
}

/**
 * Filters templates by category and search term
 * @param {string} category
 * @param {string} search
 * @returns {array}
 */
export function filterTemplates(category = "all", search = "") {
  const query = (search || "").trim().toLowerCase();
  return FORM_TEMPLATES.filter((t) => {
    const matchesCat = category === "all" || t.category === category;
    if (!matchesCat) return false;
    if (!query) return true;
    const inTitle = (t.title || "").toLowerCase().includes(query);
    const inSummary = (t.summary || "").toLowerCase().includes(query);
    const inFields = (t.fields || []).some((f) =>
      (f.label || "").toLowerCase().includes(query) ||
      (f.type || "").toLowerCase().includes(query)
    );
    return inTitle || inSummary || inFields;
  });
}
