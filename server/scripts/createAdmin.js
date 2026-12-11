/**
 * Authorized CLI Script to Bootstrap an Administrator Account in MongoDB
 * Usage:
 *   node server/scripts/createAdmin.js --username=<user> --email=<email> --name="<Full Name>" --password=<pass> [--role="Super Admin"]
 * Or interactive prompts if omitted. Never hardcodes credentials.
 */

require("dotenv").config();
const readline = require("readline");
const mongoose = require("mongoose");
const User = require("../models/User");

function parseArgs() {
    const args = {};
    process.argv.slice(2).forEach((arg) => {
        const m = arg.match(/^--([^=]+)=(.*)$/);
        if (m) args[m[1]] = m[2];
    });
    return args;
}

function ask(rl, promptText) {
    return new Promise((resolve) => rl.question(promptText, (ans) => resolve(ans.trim())));
}

(async function main() {
    const args = parseArgs();
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

    try {
        const username = (args.username || (await ask(rl, "Admin Username: "))).toLowerCase();
        const name = args.name || (await ask(rl, "Full Name: "));
        const email = (args.email || (await ask(rl, "Email Address: "))).toLowerCase();
        const role = args.role || "Super Admin";
        const password = args.password || (await ask(rl, "Password (min 8 chars, letters + numbers): "));

        rl.close();

        if (!username || !name || !email || !password || password.length < 8) {
            console.error("Invalid input: username, name, email, and password (>= 8 chars) are required.");
            process.exit(1);
        }

        await mongoose.connect(process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/ai_centre_monitor");

        const existing = await User.findOne({ $or: [{ username }, { email }] });
        if (existing) {
            console.error("Error: A user with that username or email already exists.");
            await mongoose.disconnect();
            process.exit(1);
        }

        const user = new User({
            username,
            name,
            email,
            password,
            role,
            status: "Active",
            active: true
        });
        await user.save();

        console.log(`Created ${user.role} account '${user.username}' (ID: ${user.userId}) in MongoDB.`);
        await mongoose.disconnect();
    } catch (err) {
        console.error("Failed to create admin account:", err.message);
        process.exit(1);
    }
})();
