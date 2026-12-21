import { z } from "zod";

// --- Form Validation Schemas ---

export const formFieldSchema = z.object({
    id: z.string().min(1),
    type: z.enum([
        "text", "textarea", "email", "tel", "number", "date", "time",
        "select", "checkbox", "radio", "checkbox_group", "file",
        "description", "image", "success_link", "scale", "section_break"
    ]),
    label: z.string().optional(),
    description: z.string().optional(),
    required: z.boolean().optional(),
    goToSection: z.boolean().optional(),
    placeholder: z.string().optional(),
    options: z.array(
        z.string().or(
            z.object({
                label: z.string(),
                value: z.string(),
                goto: z.string().optional()
            })
        )
    ).optional(), // For select/radio/checkbox_group
    linkUrl: z.string().optional(), // For success_link
    linkApp: z.string().optional(), // For success_link app choice
    mediaUrl: z.string().optional(), // For image
    scaleMin: z.number().optional(), // For scale min limit
    scaleLimit: z.number().optional(), // For scale max limit
    scaleBranching: z.record(z.string()).optional(), // For scale branching rules
    goto: z.string().optional(), // For section_break routing
    validation: z.object({
        min: z.number().optional(),
        max: z.number().optional(),
        pattern: z.string().optional(),
    }).optional(),
}).passthrough();

export const formDesignSchema = z.object({
    themeColor: z.string().optional(),
    banner: z.string().nullable().or(z.literal("")).optional().transform(val => val || null),
    logoLight: z.string().nullable().or(z.literal("")).optional().transform(val => val || null),
    logoDark: z.string().nullable().or(z.literal("")).optional().transform(val => val || null),
    allowMultipleResponses: z.boolean().optional(),
    multipleResponseProtection: z.enum(["standard", "unique_field", "google"]).optional(),
    uniqueFieldId: z.string().nullable().optional(),
    webTitle: z.string().optional(),
    cloudinary: z.object({
        cloudName: z.string().optional().or(z.literal("")),
        preset: z.string().optional().or(z.literal("")),
    }).optional(),
    formTitle: z.string().optional(),
    formDescription: z.string().optional(),
    section1Goto: z.string().optional(),
    responseLimit: z.preprocess((val) => (val ? parseInt(val, 10) : undefined), z.number().optional()),
});

export const saveFormSchema = z.object({
    title: z.string().optional(), // Defaults to "Untitled Form" in backend
    slug: z.string().max(60).nullable().optional(),
    description: z.string().optional(),
    fields: z.array(formFieldSchema).default([]),
    design: formDesignSchema.optional(),
    multipleResponseProtection: z.enum(["standard", "unique_field", "google"]).optional(),
    uniqueFieldId: z.string().nullable().optional(),
    responseLimit: z.preprocess((val) => (val ? parseInt(val, 10) : undefined), z.number().optional()),
    allowMultipleResponses: z.boolean().optional(),
    closingDate: z.string().nullable().optional(),
});

export const updateFormSchema = saveFormSchema.partial(); // Allow partial updates if needed, though usually we PUT full object

// --- Submission Validation ---

// Dynamic schema generator for form submissions
export function createSubmissionSchema(formConfig) {
    const shape = {};

    const hasSections = (formConfig || []).some((f) => f.type === "section_break");

    formConfig.forEach((field) => {
        // Skip display-only fields and section dividers
        if (field.type === "description" || field.type === "image" || field.type === "success_link" || field.type === "section_break") return;

        let schema;

        switch (field.type) {
            case "email":
                schema = z.string().email();
                break;
            case "number":
                schema = z.preprocess((val) => Number(val), z.number());
                break;
            case "scale":
                schema = z.preprocess((val) => Number(val), z.number());
                break;
            case "checkbox":
            case "checkbox_group":
                schema = z.array(z.string()).or(z.boolean()); // Checkbox can be array of values or boolean
                break;
            default:
                schema = z.string();
        }

        // Apply trims to strings
        if (field.type === "text" || field.type === "textarea") {
            schema = schema.trim();
        }

        if (field.required) {
            if (hasSections) {
                // When form has sections/branching, unvisited sections do not submit values
                schema = schema.optional().or(z.literal(""));
            } else {
                schema = schema.min(1, { message: `${field.label || field.id} is required` });
            }
        } else {
            schema = schema.optional().or(z.literal(""));
        }

        shape[field.id] = schema;
    });

    return z.object(shape);
}

// --- Authentication Schemas ---

export const signupSchema = z
    .object({
        name: z.string().trim().min(2, "Name must be at least 2 characters").max(64, "Name must be 64 characters or fewer"),
        username: z
            .string()
            .trim()
            .min(3, "Username must be at least 3 characters")
            .max(32, "Username must be 32 characters or fewer")
            .regex(/^[a-zA-Z0-9_]+$/, "Username can only contain letters, numbers, and underscores"),
        email: z.string().trim().email("Please enter a valid email address"),
        password: z
            .string()
            .min(8, "Password must be at least 8 characters")
            .regex(/[a-zA-Z]/, "Password must contain at least one letter")
            .regex(/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/, "Password must contain at least one number or special character"),
        confirmPassword: z.string().min(1, "Please confirm your password"),
        terms: z.boolean().refine((val) => val === true, {
            message: "You must agree to the Terms and Privacy Policy",
        }),
    })
    .refine((data) => data.password === data.confirmPassword, {
        message: "Passwords do not match",
        path: ["confirmPassword"],
    });

// Accepts username or email via 'identifier' or legacy 'username'
export const loginSchema = z.object({
    password: z.string().min(1, "Password is required"),
    identifier: z.string().optional(),
    username: z.string().optional(),
});

// Schema for creating a new sub-admin user (Super Admin provision)
export const createAdminUserSchema = z.object({
    name: z.string().trim().optional(),
    username: z
        .string()
        .trim()
        .min(3, "Username must be at least 3 characters")
        .max(32, "Username must be 32 characters or fewer")
        .regex(/^[a-zA-Z0-9_]+$/, "Username can only contain letters, numbers, and underscores"),
    email: z.string().trim().email().optional(),
    password: z
        .string()
        .min(8, "Password must be at least 8 characters"),
    role: z.enum(["user", "admin"]).optional().default("admin"),
    plan: z.enum(["free", "pro", "admin"]).optional().default("admin"),
});

export const banUserSchema = z.object({
    reason: z.string().trim().min(3, "A reason for banning the user is required"),
});

export const deleteUserSchema = z.object({
    reason: z.string().trim().min(3, "A reason for deleting the user is required"),
});

export const bulkDeleteUsersSchema = z.object({
    userIds: z.array(z.union([z.string(), z.number()]).transform(v => String(v).trim()).refine(v => v.length > 0, { message: "User ID cannot be empty" })).min(1, "At least one user ID must be provided"),
    reason: z.string().trim().min(3, "A reason for deleting the users is required"),
});

export const updatePlanSchema = z.object({
    plan: z.enum(["free", "pro", "admin"], {
        errorMap: () => ({ message: "Plan must be 'free', 'pro', or 'admin'" }),
    }),
});

export const updateLimitsSchema = z.object({
    max_forms: z.number().int().min(1).optional().nullable(),
    max_pages_per_form: z.number().int().min(1).optional().nullable(),
    max_fields_per_form: z.number().int().min(1).optional().nullable(),
    max_responses_per_form: z.number().int().min(1).optional().nullable(),
    max_total_responses: z.number().int().min(1).optional().nullable(),
    max_storage_bytes: z.number().int().min(0).optional().nullable(),
    max_file_size_bytes: z.number().int().min(1).optional().nullable(),
});

export const updateStorageProviderSchema = z.object({
    storage_provider: z.enum(["none", "google_drive", "cloudinary"], {
        errorMap: () => ({ message: "Storage provider must be 'none', 'google_drive', or 'cloudinary'" })
    })
});

export const forgotPasswordSchema = z.object({
    identifier: z.string().trim().min(2, "Please enter your username or email address"),
});

export const resetPasswordSchema = z.object({
    token: z.string().trim().min(10, "Invalid reset token"),
    password: z.string().min(8, "Password must be at least 8 characters").refine(
        (val) => /[a-zA-Z]/.test(val) && /[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/.test(val),
        { message: "Password must contain letters and at least one number or symbol" }
    ),
    confirmPassword: z.string().optional(),
}).refine(
    (data) => !data.confirmPassword || data.password === data.confirmPassword,
    { message: "Passwords do not match", path: ["confirmPassword"] }
);

/**
 * Validate data against a Zod schema.
 * Throws an error if validation fails.
 */
export async function validate(schema, data) {
    try {
        return await schema.parseAsync(data);
    } catch (error) {
        if (error instanceof z.ZodError) {
            // Safely handle issues/errors array
            const issues = error.issues || error.errors || [];
            const messages = issues.map((e) => `${e.path.join(".")}: ${e.message}`).join(", ");
            throw new Error(`Validation Error: ${messages}`);
        }
        throw error;
    }
}
