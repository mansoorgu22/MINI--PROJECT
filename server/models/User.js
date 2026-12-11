const mongoose = require("mongoose");
const bcrypt = require("bcryptjs");
const { VALID_ROLES } = require("../config/rbac");

const UserSchema = new mongoose.Schema({
    userId: {
        type: String,
        unique: true,
        sparse: true,
        trim: true
    },
    username: {
        type: String,
        required: [true, "Username is required"],
        unique: true,
        trim: true,
        lowercase: true,
        minlength: [3, "Username must be at least 3 characters"],
        maxlength: [50, "Username cannot exceed 50 characters"]
    },
    password: {
        type: String,
        required: [true, "Password is required"],
        minlength: [6, "Password must be at least 6 characters"]
    },
    role: {
        type: String,
        enum: VALID_ROLES,
        default: "Teacher"
    },
    name: {
        type: String,
        required: [true, "Full name is required"],
        trim: true
    },
    email: {
        type: String,
        trim: true,
        lowercase: true,
        default: ""
    },
    phone: {
        type: String,
        trim: true,
        default: ""
    },
    centreId: {
        type: String,
        default: "C001"
    },
    status: {
        type: String,
        enum: ["Active", "Inactive", "Suspended"],
        default: "Active"
    },
    active: {
        type: Boolean,
        default: true
    },
    tokenVersion: {
        type: Number,
        default: 0
    },
    otpHash: {
        type: String,
        default: null
    },
    otpExpires: {
        type: Date,
        default: null
    },
    otpAttempts: {
        type: Number,
        default: 0
    },
    otpLastSentAt: {
        type: Date,
        default: null
    },
    resetSessionHash: {
        type: String,
        default: null
    },
    resetSessionExpires: {
        type: Date,
        default: null
    },
    passwordChangedAt: {
        type: Date,
        default: null
    },
    lastLogin: {
        type: Date
    }
}, {
    timestamps: true
});

// Enforce unique non-empty email addresses while safely allowing legacy docs if any empty
UserSchema.index(
    { email: 1 },
    {
        unique: true,
        partialFilterExpression: { email: { $type: "string", $gt: "" } }
    }
);

// Keep `active` boolean and `status` enum consistent, assign userId if absent, and hash password
UserSchema.pre("save", async function (next) {
    if (!this.userId) {
        this.userId = "USR-" + Date.now().toString(36).toUpperCase() + "-" + Math.floor(100 + Math.random() * 900);
    }

    if (this.isModified("status") && !this.isModified("active")) {
        this.active = this.status === "Active";
    } else if (this.isModified("active") && !this.isModified("status")) {
        this.status = this.active ? "Active" : "Inactive";
    } else if (!this.status) {
        this.status = this.active === false ? "Inactive" : "Active";
    }

    if (!this.isModified("password")) {
        return next();
    }

    try {
        const salt = await bcrypt.genSalt(12);
        this.password = await bcrypt.hash(this.password, salt);
        this.passwordChangedAt = new Date();
        next();
    } catch (err) {
        next(err);
    }
});

// Helper method: Compare candidate password with stored bcrypt hash
UserSchema.methods.matchPassword = async function (enteredPassword) {
    if (!enteredPassword || !this.password) return false;
    return await bcrypt.compare(enteredPassword, this.password);
};

UserSchema.methods.isAccountActive = function () {
    return this.active === true && this.status === "Active";
};

// Strictly exclude sensitive authentication data from all JSON responses
UserSchema.methods.toJSON = function () {
    const obj = this.toObject();
    obj.id = String(obj._id);
    delete obj.password;
    delete obj.otpHash;
    delete obj.otpExpires;
    delete obj.otpAttempts;
    delete obj.otpLastSentAt;
    delete obj.resetSessionHash;
    delete obj.resetSessionExpires;
    delete obj.tokenVersion;
    return obj;
};

module.exports = mongoose.model("User", UserSchema);
