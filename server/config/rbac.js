// Centralized Role-Based Access Control (RBAC) Policy
// Shared across Express HTML guards, Express API routes, and client sidebar/UI helpers.

const VALID_ROLES = [
    "Super Admin",
    "Admin",
    "Principal",
    "Accountant",
    "Faculty",
    "Trainer",
    "Teacher",
    "Auditor"
];

const ROLE_DEFAULT_ROUTES = {
    "Super Admin": "index.html",
    "Admin": "index.html",
    "Principal": "index.html",
    "Accountant": "fees.html",
    "Faculty": "academics.html",
    "Trainer": "attendance.html",
    "Teacher": "academics.html",
    "Auditor": "reports.html"
};

const ROLE_PERMISSIONS = {
    "Super Admin": ["*"],
    "Admin": ["*"],
    "Principal": [
        "view_all",
        "view_dashboard",
        "manage_students",
        "view_students",
        "manage_attendance",
        "manage_academics",
        "manage_marks",
        "manage_infrastructure",
        "manage_monitoring",
        "view_fees",
        "view_reports"
    ],
    "Accountant": [
        "view_students",
        "manage_fees",
        "collect_fees",
        "view_fees",
        "view_reports"
    ],
    "Faculty": [
        "view_students",
        "manage_attendance",
        "manage_academics",
        "manage_marks",
        "view_reports"
    ],
    "Trainer": [
        "view_students",
        "manage_attendance",
        "manage_academics",
        "manage_marks",
        "view_reports"
    ],
    "Teacher": [
        "view_students",
        "manage_attendance",
        "manage_academics",
        "manage_marks",
        "view_reports"
    ],
    "Auditor": [
        "view_dashboard",
        "view_students",
        "view_fees",
        "view_reports",
        "view_infrastructure",
        "view_monitoring"
    ]
};

const PAGE_ACCESS = {
    "index.html": ["Super Admin", "Admin", "Principal", "Auditor"],
    "student.html": ["Super Admin", "Admin", "Principal", "Accountant", "Faculty", "Trainer", "Teacher"],
    "student-profile.html": ["Super Admin", "Admin", "Principal", "Accountant", "Faculty", "Trainer", "Teacher"],
    "fees.html": ["Super Admin", "Admin", "Principal", "Accountant"],
    "academics.html": ["Super Admin", "Admin", "Principal", "Faculty", "Trainer", "Teacher"],
    "attendance.html": ["Super Admin", "Admin", "Principal", "Faculty", "Trainer", "Teacher"],
    "attendance-manage.html": ["Super Admin", "Admin", "Principal", "Faculty", "Trainer", "Teacher"],
    "infrastructure.html": ["Super Admin", "Admin", "Principal", "Auditor"],
    "live-monitoring.html": ["Super Admin", "Admin", "Principal", "Auditor"],
    "reports.html": ["Super Admin", "Admin", "Principal", "Accountant", "Faculty", "Trainer", "Teacher", "Auditor"],
    "notifications.html": ["Super Admin", "Admin", "Principal", "Accountant", "Faculty", "Trainer", "Teacher", "Auditor"],
    "settings.html": ["Super Admin", "Admin"]
};

function getDefaultRouteForRole(role) {
    return ROLE_DEFAULT_ROUTES[role] || "index.html";
}

function getPermissionsForRole(role) {
    return ROLE_PERMISSIONS[role] || [];
}

function canAccessPage(role, pageName) {
    if (!role || !pageName) return false;
    const cleanPage = String(pageName).split("/").pop().split("?")[0].toLowerCase();
    if (cleanPage === "login.html") return true;
    const allowed = PAGE_ACCESS[cleanPage];
    if (!allowed) return false;
    return allowed.includes(role);
}

function getAllowedPagesForRole(role) {
    if (!role) return [];
    return Object.keys(PAGE_ACCESS).filter((page) => PAGE_ACCESS[page].includes(role));
}

module.exports = {
    VALID_ROLES,
    ROLE_DEFAULT_ROUTES,
    ROLE_PERMISSIONS,
    PAGE_ACCESS,
    getDefaultRouteForRole,
    getPermissionsForRole,
    canAccessPage,
    getAllowedPagesForRole
};
