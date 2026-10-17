/**
 * KumoFumi Form Templates Library
 * Pre-built, production-ready form templates across multiple categories.
 */

export const TEMPLATE_CATEGORIES = [
  { id: "all", label: "All Templates", icon: "fa-shapes" },
  { id: "contact", label: "Contact & Inquiries", icon: "fa-envelope-open-text" },
  { id: "feedback", label: "Feedback & Reviews", icon: "fa-heart-circle-check" },
  { id: "events", label: "Events & RSVP", icon: "fa-calendar-check" },
  { id: "hr", label: "HR & Careers", icon: "fa-briefcase" },
  { id: "support", label: "Support & Bugs", icon: "fa-bug" },
  { id: "business", label: "Orders & Requests", icon: "fa-cart-shopping" },
];

export const FORM_TEMPLATES = [
  {
    id: "contact-us",
    title: "Contact Us & General Inquiries",
    category: "contact",
    icon: "fa-envelope-open-text",
    color: "#2563eb",
    summary: "Standard contact form for collecting customer inquiries, sales questions, and partner requests.",
    design: {
      themeColor: "#2563eb",
      formTitle: "Contact Us",
      webTitle: "Contact Us | Get in Touch",
      formDescription: "Have questions, project ideas, or want to work together? Fill out the form below and our team will get back to you within 24 hours.",
      responseLimit: null,
      closingDate: null,
      allowMultipleResponses: true,
      multipleResponseProtection: "standard",
    },
    fields: [
      {
        type: "text",
        label: "Full Name",
        placeholder: "e.g. Jane Doe",
        required: true,
        description: "",
      },
      {
        type: "email",
        label: "Email Address",
        placeholder: "jane.doe@example.com",
        required: true,
        description: "We'll send our response to this email address.",
      },
      {
        type: "tel",
        label: "Phone Number",
        placeholder: "1234567890",
        required: false,
        description: "Optional, if you prefer a phone call.",
      },
      {
        type: "select",
        label: "Inquiry Reason",
        placeholder: "Select an option...",
        required: true,
        description: "Help us route your message to the right team.",
        goToSection: false,
        options: [
          { label: "General Inquiry", value: "General Inquiry", goto: "continue" },
          { label: "Sales & Partnerships", value: "Sales & Partnerships", goto: "continue" },
          { label: "Technical Support", value: "Technical Support", goto: "continue" },
          { label: "Billing & Invoices", value: "Billing & Invoices", goto: "continue" },
          { label: "Feedback & Suggestions", value: "Feedback & Suggestions", goto: "continue" },
        ],
      },
      {
        type: "text",
        label: "Subject",
        placeholder: "Brief overview of your inquiry",
        required: true,
        description: "",
      },
      {
        type: "textarea",
        label: "Your Message",
        placeholder: "Please describe your inquiry with as much detail as possible...",
        required: true,
        description: "",
      },
      {
        type: "radio",
        label: "Preferred Contact Method",
        placeholder: "",
        required: true,
        description: "",
        goToSection: false,
        options: [
          { label: "Email", value: "Email", goto: "continue" },
          { label: "Phone Call", value: "Phone Call", goto: "continue" },
          { label: "WhatsApp", value: "WhatsApp", goto: "continue" },
        ],
      },
    ],
  },
  {
    id: "customer-feedback",
    title: "Customer Feedback & CSAT Survey",
    category: "feedback",
    icon: "fa-heart-circle-check",
    color: "#10b981",
    summary: "Collect customer satisfaction ratings, feature feedback, and net promoter insights.",
    design: {
      themeColor: "#10b981",
      formTitle: "Customer Satisfaction Survey",
      webTitle: "Feedback & CSAT Survey",
      formDescription: "Your feedback shapes our product! Please take 2 minutes to share your experience with us.",
      responseLimit: null,
      closingDate: null,
      allowMultipleResponses: false,
      multipleResponseProtection: "standard",
    },
    fields: [
      {
        type: "scale",
        label: "Overall Satisfaction",
        placeholder: "",
        required: true,
        description: "How satisfied are you with our product or service? (1 = Very Dissatisfied, 10 = Highly Satisfied)",
        scaleMin: 1,
        scaleLimit: 10,
        scaleBranching: {},
      },
      {
        type: "textarea",
        label: "What do you like most about our product?",
        placeholder: "Tell us about what worked well or stood out for you...",
        required: true,
        description: "",
      },
      {
        type: "checkbox_group",
        label: "Which features do you use most frequently?",
        placeholder: "",
        required: false,
        description: "Select all that apply",
        goToSection: false,
        options: [
          { label: "Form Builder & Customization", value: "Form Builder", goto: "continue" },
          { label: "Live Responses & Data Table", value: "Responses Table", goto: "continue" },
          { label: "Analytics & Export Reports (CSV/PDF)", value: "Analytics & Export", goto: "continue" },
          { label: "Team Collaboration & User Roles", value: "Team Collaboration", goto: "continue" },
          { label: "Email Notifications & Alerts", value: "Email Notifications", goto: "continue" },
        ],
      },
      {
        type: "radio",
        label: "How likely are you to recommend us to a colleague or friend?",
        placeholder: "",
        required: true,
        description: "",
        goToSection: false,
        options: [
          { label: "Extremely Likely (9-10)", value: "Extremely Likely", goto: "continue" },
          { label: "Likely (7-8)", value: "Likely", goto: "continue" },
          { label: "Neutral (5-6)", value: "Neutral", goto: "continue" },
          { label: "Unlikely (1-4)", value: "Unlikely", goto: "continue" },
        ],
      },
      {
        type: "textarea",
        label: "What is one thing we could improve?",
        placeholder: "Any suggestions, bug reports, or feature ideas...",
        required: false,
        description: "",
      },
      {
        type: "radio",
        label: "May our product team contact you regarding your answers?",
        placeholder: "",
        required: true,
        description: "",
        goToSection: false,
        options: [
          { label: "Yes, you may contact me", value: "Yes", goto: "continue" },
          { label: "No, please keep anonymous", value: "No", goto: "continue" },
        ],
      },
      {
        type: "email",
        label: "Your Email Address",
        placeholder: "name@example.com (Optional)",
        required: false,
        description: "Only needed if you opted in for follow-up above.",
      },
    ],
  },
  {
    id: "event-rsvp",
    title: "Event Registration & RSVP",
    category: "events",
    icon: "fa-calendar-check",
    color: "#8b5cf6",
    summary: "Manage attendee RSVPs, attendance mode, guest counts, and dietary requirements.",
    design: {
      themeColor: "#8b5cf6",
      formTitle: "Event Registration & RSVP",
      webTitle: "Event Registration | Reserve Your Spot",
      formDescription: "We are excited to have you join us! Please confirm your attendance and provide your details below.",
      responseLimit: 250,
      closingDate: null,
      allowMultipleResponses: false,
      multipleResponseProtection: "standard",
    },
    fields: [
      {
        type: "text",
        label: "Attendee Full Name",
        placeholder: "e.g. Alex Morgan",
        required: true,
        description: "",
      },
      {
        type: "email",
        label: "Email Address",
        placeholder: "alex@company.com",
        required: true,
        description: "Event tickets and calendar invites will be dispatched here.",
      },
      {
        type: "tel",
        label: "Mobile Contact Number",
        placeholder: "1234567890",
        required: true,
        description: "For urgent day-of event updates via SMS.",
      },
      {
        type: "radio",
        label: "Will you attend in person or virtually?",
        placeholder: "",
        required: true,
        description: "",
        goToSection: false,
        options: [
          { label: "In-Person Attendance (Main Hall)", value: "In-Person", goto: "continue" },
          { label: "Virtual Livestream & Q&A", value: "Virtual", goto: "continue" },
          { label: "Unable to Attend (Regrets)", value: "Regrets", goto: "continue" },
        ],
      },
      {
        type: "select",
        label: "Number of Additional Guests",
        placeholder: "Select guest count...",
        required: true,
        description: "",
        goToSection: false,
        options: [
          { label: "0 (Attending alone)", value: "0", goto: "continue" },
          { label: "1 Guest", value: "1", goto: "continue" },
          { label: "2 Guests", value: "2", goto: "continue" },
          { label: "3+ Guests (Group)", value: "3+", goto: "continue" },
        ],
      },
      {
        type: "checkbox_group",
        label: "Which breakout sessions will you attend?",
        placeholder: "",
        required: true,
        description: "Choose your preferred tracks",
        goToSection: false,
        options: [
          { label: "Morning Keynote & Industry Roadmap", value: "Keynote", goto: "continue" },
          { label: "Hands-on Technical Workshops", value: "Workshops", goto: "continue" },
          { label: "Panel Discussion: Future Innovations", value: "Panel Discussion", goto: "continue" },
          { label: "Networking Mixer & Dinner", value: "Networking Mixer", goto: "continue" },
        ],
      },
      {
        type: "select",
        label: "Dietary Preferences",
        placeholder: "Select meal preference...",
        required: true,
        description: "We cater to all dietary needs for in-person attendees.",
        goToSection: false,
        options: [
          { label: "Standard / No Preference", value: "Standard", goto: "continue" },
          { label: "Vegetarian", value: "Vegetarian", goto: "continue" },
          { label: "Vegan", value: "Vegan", goto: "continue" },
          { label: "Gluten-Free", value: "Gluten-Free", goto: "continue" },
          { label: "Halal", value: "Halal", goto: "continue" },
          { label: "Kosher", value: "Kosher", goto: "continue" },
        ],
      },
      {
        type: "textarea",
        label: "Special Accommodations or Questions",
        placeholder: "Wheelchair accessibility, allergies, or questions for our speakers...",
        required: false,
        description: "",
      },
    ],
  },
  {
    id: "job-application",
    title: "Job Application & Candidate Intake",
    category: "hr",
    icon: "fa-briefcase",
    color: "#0284c7",
    summary: "Screen candidate qualifications, gather portfolio URLs, and collect resumes.",
    design: {
      themeColor: "#0284c7",
      formTitle: "Job Application Form",
      webTitle: "Careers | Apply Today",
      formDescription: "We are always searching for driven, innovative talent. Complete the application below to be considered for our open positions.",
      responseLimit: null,
      closingDate: null,
      allowMultipleResponses: false,
      multipleResponseProtection: "standard",
    },
    fields: [
      {
        type: "text",
        label: "Candidate Full Name",
        placeholder: "e.g. Sarah Connor",
        required: true,
        description: "",
      },
      {
        type: "email",
        label: "Email Address",
        placeholder: "sarah.connor@example.com",
        required: true,
        description: "",
      },
      {
        type: "tel",
        label: "Phone Number",
        placeholder: "1234567890",
        required: true,
        description: "",
      },
      {
        type: "select",
        label: "Role Applied For",
        placeholder: "Select role...",
        required: true,
        description: "",
        goToSection: false,
        options: [
          { label: "Senior Full Stack Engineer", value: "Senior Full Stack Engineer", goto: "continue" },
          { label: "Frontend Developer (UI/UX)", value: "Frontend Developer", goto: "continue" },
          { label: "Backend / Cloud Infrastructure Engineer", value: "Backend Engineer", goto: "continue" },
          { label: "Product Designer", value: "Product Designer", goto: "continue" },
          { label: "Technical Product Manager", value: "Product Manager", goto: "continue" },
          { label: "Customer Success & Operations", value: "Customer Success", goto: "continue" },
        ],
      },
      {
        type: "text",
        label: "LinkedIn or Portfolio Website",
        placeholder: "https://linkedin.com/in/...",
        required: false,
        description: "Link to your GitHub, personal site, or LinkedIn profile.",
      },
      {
        type: "select",
        label: "Years of Relevant Experience",
        placeholder: "Select experience...",
        required: true,
        description: "",
        goToSection: false,
        options: [
          { label: "Junior (0 - 2 years)", value: "0-2 years", goto: "continue" },
          { label: "Mid-Level (3 - 5 years)", value: "3-5 years", goto: "continue" },
          { label: "Senior (5 - 8 years)", value: "5-8 years", goto: "continue" },
          { label: "Staff / Principal (8+ years)", value: "8+ years", goto: "continue" },
        ],
      },
      {
        type: "date",
        label: "Earliest Available Start Date",
        placeholder: "",
        required: true,
        description: "",
      },
      {
        type: "file",
        label: "Upload Resume / CV",
        placeholder: "",
        required: true,
        description: "Accepted formats: PDF or DOCX (Max 10MB)",
      },
      {
        type: "textarea",
        label: "Cover Note / Why do you want to join us?",
        placeholder: "Tell us what makes you a great fit and what excites you about this role...",
        required: true,
        description: "",
      },
    ],
  },
  {
    id: "bug-report",
    title: "Bug Report & Issue Tracker",
    category: "support",
    icon: "fa-bug",
    color: "#e11d48",
    summary: "Standard ticket for gathering steps to reproduce, browser details, severity, and logs.",
    design: {
      themeColor: "#e11d48",
      formTitle: "Bug Report & Technical Support",
      webTitle: "Submit a Bug Report",
      formDescription: "Spotted a glitch or unexpected behavior? Submit the details below to help our engineers investigate and resolve it promptly.",
      responseLimit: null,
      closingDate: null,
      allowMultipleResponses: true,
      multipleResponseProtection: "standard",
    },
    fields: [
      {
        type: "text",
        label: "Issue Summary",
        placeholder: "e.g. Export to Excel button produces a 500 error on Safari",
        required: true,
        description: "A short, descriptive headline summarizing the bug.",
      },
      {
        type: "email",
        label: "Reporter Email",
        placeholder: "yourname@domain.com",
        required: true,
        description: "We'll update you when the issue is resolved.",
      },
      {
        type: "radio",
        label: "Severity / Priority Level",
        placeholder: "",
        required: true,
        description: "",
        goToSection: false,
        options: [
          { label: "Critical (System is completely down / Data loss)", value: "Critical", goto: "continue" },
          { label: "High (Core functionality blocked, no workaround)", value: "High", goto: "continue" },
          { label: "Medium (Feature broken but workaround exists)", value: "Medium", goto: "continue" },
          { label: "Low (Minor cosmetic glitch or typo)", value: "Low", goto: "continue" },
        ],
      },
      {
        type: "select",
        label: "Operating System & Environment",
        placeholder: "Select your operating system...",
        required: true,
        description: "",
        goToSection: false,
        options: [
          { label: "Windows 11 / 10 - Google Chrome", value: "Windows Chrome", goto: "continue" },
          { label: "Windows 11 / 10 - Microsoft Edge", value: "Windows Edge", goto: "continue" },
          { label: "macOS - Apple Safari", value: "macOS Safari", goto: "continue" },
          { label: "macOS - Google Chrome", value: "macOS Chrome", goto: "continue" },
          { label: "Linux (Ubuntu / Debian / Fedora) - Firefox", value: "Linux Firefox", goto: "continue" },
          { label: "iOS (iPhone / iPad) - Mobile Safari", value: "iOS Safari", goto: "continue" },
          { label: "Android - Chrome Mobile", value: "Android Chrome", goto: "continue" },
        ],
      },
      {
        type: "textarea",
        label: "Steps to Reproduce",
        placeholder: "1. Navigate to Settings\n2. Click on 'Export'\n3. Observe error popup...",
        required: true,
        description: "Step-by-step instructions to reproduce the issue.",
      },
      {
        type: "textarea",
        label: "Expected vs Actual Behavior",
        placeholder: "Expected: A .xlsx file downloads\nActual: An error badge appears saying 'Internal Server Error'",
        required: true,
        description: "",
      },
      {
        type: "file",
        label: "Screenshot or Console Log File",
        placeholder: "",
        required: false,
        description: "Attach an image or log file to accelerate debugging.",
      },
    ],
  },
  {
    id: "course-evaluation",
    title: "Course & Workshop Evaluation",
    category: "feedback",
    icon: "fa-graduation-cap",
    color: "#f59e0b",
    summary: "Collect student/attendee ratings for instructors, course pace, and syllabus content.",
    design: {
      themeColor: "#f59e0b",
      formTitle: "Course & Workshop Feedback",
      webTitle: "Course Evaluation Form",
      formDescription: "Thank you for participating! Please share your thoughts on the instructor, syllabus, and overall experience to help us improve.",
      responseLimit: null,
      closingDate: null,
      allowMultipleResponses: false,
      multipleResponseProtection: "standard",
    },
    fields: [
      {
        type: "text",
        label: "Course / Workshop Title",
        placeholder: "e.g. Advanced JavaScript & Cloudflare Workers Masterclass",
        required: true,
        description: "",
      },
      {
        type: "scale",
        label: "Instructor Knowledge & Clarity",
        placeholder: "",
        required: true,
        description: "How clearly did the instructor explain core concepts? (1 = Poor, 5 = Excellent)",
        scaleMin: 1,
        scaleLimit: 5,
        scaleBranching: {},
      },
      {
        type: "radio",
        label: "Course Pacing",
        placeholder: "",
        required: true,
        description: "",
        goToSection: false,
        options: [
          { label: "Too Fast (Hard to follow)", value: "Too Fast", goto: "continue" },
          { label: "Just Right (Well balanced)", value: "Just Right", goto: "continue" },
          { label: "Too Slow (Could cover more)", value: "Too Slow", goto: "continue" },
        ],
      },
      {
        type: "textarea",
        label: "What was the most valuable lesson or concept covered?",
        placeholder: "Tell us what you found most helpful or practical...",
        required: true,
        description: "",
      },
      {
        type: "textarea",
        label: "What topics would you like to see covered in future workshops?",
        placeholder: "Suggest topics, tools, or hands-on exercises...",
        required: false,
        description: "",
      },
      {
        type: "radio",
        label: "Would you recommend this course to peers or colleagues?",
        placeholder: "",
        required: true,
        description: "",
        goToSection: false,
        options: [
          { label: "Strongly Recommend", value: "Strongly Recommend", goto: "continue" },
          { label: "Recommend", value: "Recommend", goto: "continue" },
          { label: "Neutral", value: "Neutral", goto: "continue" },
          { label: "Do Not Recommend", value: "Do Not Recommend", goto: "continue" },
        ],
      },
    ],
  },
  {
    id: "product-order",
    title: "Product Order & Custom Service Request",
    category: "business",
    icon: "fa-cart-shopping",
    color: "#059669",
    summary: "Receive customer quotes, custom order requirements, billing details, and timelines.",
    design: {
      themeColor: "#059669",
      formTitle: "Service Order & Quote Request",
      webTitle: "Order & Quote Request",
      formDescription: "Configure your service package and request an official quote or invoice from our operations team.",
      responseLimit: null,
      closingDate: null,
      allowMultipleResponses: true,
      multipleResponseProtection: "standard",
    },
    fields: [
      {
        type: "text",
        label: "Company / Client Name",
        placeholder: "e.g. Acme Corporation",
        required: true,
        description: "",
      },
      {
        type: "email",
        label: "Billing / Contact Email",
        placeholder: "billing@acme.com",
        required: true,
        description: "Official invoices and order confirmation will be sent here.",
      },
      {
        type: "tel",
        label: "Contact Phone Number",
        placeholder: "1234567890",
        required: true,
        description: "",
      },
      {
        type: "select",
        label: "Service Package Tier",
        placeholder: "Choose a tier...",
        required: true,
        description: "",
        goToSection: false,
        options: [
          { label: "Starter Package ($299 / mo)", value: "Starter", goto: "continue" },
          { label: "Professional Business Tier ($799 / mo)", value: "Professional", goto: "continue" },
          { label: "Enterprise Custom Infrastructure ($1,999+ / mo)", value: "Enterprise", goto: "continue" },
          { label: "One-off Architectural Consultation ($450)", value: "Consultation", goto: "continue" },
        ],
      },
      {
        type: "checkbox_group",
        label: "Select Optional Add-ons",
        placeholder: "",
        required: false,
        description: "Select all that apply",
        goToSection: false,
        options: [
          { label: "Dedicated 24/7 Phone Support SLA", value: "24/7 SLA", goto: "continue" },
          { label: "Custom Database Migration & Audit", value: "Data Migration", goto: "continue" },
          { label: "Hands-on Team Training Workshop", value: "Team Training", goto: "continue" },
          { label: "Custom SSO & Identity Provider Integration", value: "SSO Integration", goto: "continue" },
        ],
      },
      {
        type: "date",
        label: "Target Kickoff / Delivery Date",
        placeholder: "",
        required: true,
        description: "",
      },
      {
        type: "textarea",
        label: "Project Scope & Specific Requirements",
        placeholder: "Please detail your timeline, user volume, and specific technical specifications...",
        required: true,
        description: "",
      },
      {
        type: "textarea",
        label: "Billing Address & Tax ID",
        placeholder: "Company address, City, Country, Postal Code, VAT/Tax ID...",
        required: true,
        description: "",
      },
    ],
  },
  {
    id: "leave-request",
    title: "Employee Time-Off & Leave Request",
    category: "hr",
    icon: "fa-plane-departure",
    color: "#6366f1",
    summary: "Manage annual vacation, sick leaves, personal days, and remote work requests with manager approval.",
    design: {
      themeColor: "#6366f1",
      formTitle: "Employee Leave & Time-Off Request",
      webTitle: "Leave Request Form",
      formDescription: "Submit your planned time off for review by your team lead and HR department.",
      responseLimit: null,
      closingDate: null,
      allowMultipleResponses: true,
      multipleResponseProtection: "standard",
    },
    fields: [
      {
        type: "text",
        label: "Employee Full Name",
        placeholder: "e.g. David Miller",
        required: true,
        description: "",
      },
      {
        type: "text",
        label: "Department & Employee ID",
        placeholder: "e.g. Engineering - EMP5042",
        required: true,
        description: "",
      },
      {
        type: "email",
        label: "Work Email Address",
        placeholder: "david.miller@company.com",
        required: true,
        description: "",
      },
      {
        type: "select",
        label: "Leave Category",
        placeholder: "Select leave type...",
        required: true,
        description: "",
        goToSection: false,
        options: [
          { label: "Annual Vacation / Paid Time Off (PTO)", value: "Annual Vacation", goto: "continue" },
          { label: "Sick / Medical Leave", value: "Sick Leave", goto: "continue" },
          { label: "Personal / Family Emergency", value: "Personal Leave", goto: "continue" },
          { label: "Parental / Maternity / Paternity Leave", value: "Parental Leave", goto: "continue" },
          { label: "Remote Work / Work From Anywhere Request", value: "Remote Work", goto: "continue" },
          { label: "Unpaid Leave of Absence", value: "Unpaid Leave", goto: "continue" },
        ],
      },
      {
        type: "date",
        label: "Leave Start Date",
        placeholder: "",
        required: true,
        description: "First day of absence",
      },
      {
        type: "date",
        label: "Leave End Date",
        placeholder: "",
        required: true,
        description: "Last day of absence",
      },
      {
        type: "textarea",
        label: "Handover Plan & Coverage Notes",
        placeholder: "Outline who will cover your urgent responsibilities and any key project handovers...",
        required: true,
        description: "",
      },
      {
        type: "tel",
        label: "Emergency Contact Phone Number",
        placeholder: "1234567890",
        required: false,
        description: "In case of urgent business emergencies while away.",
      },
    ],
  },
];

/**
 * Creates a clean, deep-cloned instance of a template with fresh unique IDs
 * @param {object} template
 * @returns {{ design: object, fields: array }}
 */
export function instantiateTemplate(template) {
  if (!template) throw new Error("Template is required");

  // Deep clone design
  const design = JSON.parse(JSON.stringify(template.design || {}));
  design.formTitle = template.design.formTitle || template.title || "Untitled Form";
  design.formDescription = template.design.formDescription || template.summary || "";
  design.themeColor = template.design.themeColor || template.color || "#db4437";

  // Deep clone fields and assign unique IDs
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
    const inTitle = t.title.toLowerCase().includes(query);
    const inSummary = t.summary.toLowerCase().includes(query);
    const inFields = (t.fields || []).some((f) =>
      (f.label || "").toLowerCase().includes(query) ||
      (f.type || "").toLowerCase().includes(query)
    );
    return inTitle || inSummary || inFields;
  });
}
