import mongoose from "mongoose";
import User from "../../models/users/user.model.js";
import Shift from "../../models/shifts/shift.model.js";
import bcrypt from "bcryptjs";
import crypto from "crypto";
import Department from "../../models/departments/department.model.js";
import ProbationPolicy from "../../models/probation/probationPolicy.model.js";
import { sendAccountWelcomeEmail } from "../../services/email.service.js";

/* ─────────────────────────────────────────────
   GET ALL EMPLOYEES (with summary stats)
 ───────────────────────────────────────────── */
export const getAllEmployees = async (req, res) => {
    try {
        const { search, department, designation, employementType, status, role, all } = req.query;

        // Build query
        const query = {};

        // Check if HR caller has specific visibleEmployees configured (unless all=true requested for search)
        const currentUserId = req.user?.id || req.user?.userId;
        let hrVisibleIds = null;
        if (all !== "true" && currentUserId) {
            const currentUser = await User.findById(currentUserId).select("role visibleEmployees").lean();
            if (currentUser && currentUser.role === "hr" && currentUser.visibleEmployees && currentUser.visibleEmployees.length > 0) {
                hrVisibleIds = currentUser.visibleEmployees;
                query._id = { $in: hrVisibleIds };
            }
        }

        if (search) {
            const cleanSearch = String(search).trim();
            const escaped = cleanSearch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
            const searchRegex = new RegExp(escaped, "i");
            query.$or = [
                { firstName: searchRegex },
                { lastName: searchRegex },
                { fullName: searchRegex },
                { email: searchRegex },
                { employeeId: searchRegex },
                { department: searchRegex },
                { designation: searchRegex },
                { phoneNumber: searchRegex }
            ];
        }

        if (department) {
            query.department = department;
        }

        if (designation) {
            query.designation = designation;
        }

        if (employementType) {
            query.employementType = employementType;
        }

        if (status) {
            query.status = status;
        }

        if (role) {
            query.role = role;
        }

        // Fetch employees
        const employees = await User.find(query)
            .populate("managerId", "fullName employeeId designation department")
            .populate("dottedManagerId", "fullName employeeId designation department")
            .populate("probationPolicy", "name days description")
            .select("-password")
            .sort({ createdAt: -1 })
            .lean();

        // Attach assigned shift from Shift collection
        try {
            const allShifts = await Shift.find().select("name code startTime endTime breakMinutes workingDays assignedEmployees").lean();
            const defaultShift = allShifts.find(s => s.code === "GEN-01") || allShifts[0] || null;
            const empShiftMap = {};
            allShifts.forEach(shift => {
                (shift.assignedEmployees || []).forEach(empId => {
                    empShiftMap[empId.toString()] = {
                        _id: shift._id,
                        name: shift.name,
                        code: shift.code,
                        startTime: shift.startTime,
                        endTime: shift.endTime,
                        breakMinutes: shift.breakMinutes,
                        workingDays: shift.workingDays
                    };
                });
            });

            employees.forEach(emp => {
                emp.assignedShift = empShiftMap[emp._id.toString()] || defaultShift || null;
            });
        } catch (shiftErr) {
            console.error("Error mapping shifts in getAllEmployees:", shiftErr);
        }

        // Compute stats from accessible active employees
        const statsQuery = hrVisibleIds ? { _id: { $in: hrVisibleIds } } : {};
        const allUsers = await User.find(statsQuery).lean();
        const total = allUsers.length;
        const active = allUsers.filter(e => e.status === "active").length;
        const inactive = allUsers.filter(e => e.status === "inactive" || e.status === "terminated").length;

        // New joiners in last 30 days
        const thirtyDaysAgo = new Date();
        thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 30);
        const newJoiners = allUsers.filter(e => e.joiningDate && new Date(e.joiningDate) >= thirtyDaysAgo).length;

        const fullTime = allUsers.filter(e => e.employementType === "full_time").length;
        const intern = allUsers.filter(e => e.employementType === "intern" || e.role === "intern").length;

        return res.status(200).json({
            success: true,
            summary: {
                total,
                active,
                inactive,
                newJoiners,
                fullTime,
                intern
            },
            employees
        });
    } catch (error) {
        console.error("Get All Employees Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/* ─────────────────────────────────────────────
   GET SINGLE EMPLOYEE
 ───────────────────────────────────────────── */
export const getEmployeeById = async (req, res) => {
    try {
        const { id } = req.params;
        let query = {};
        if (mongoose.Types.ObjectId.isValid(id)) {
            query = { _id: id };
        } else {
            query = { employeeId: id };
        }

        let employee = await User.findOne(query)
            .populate("managerId", "fullName employeeId designation department email")
            .populate("dottedManagerId", "fullName employeeId designation department email")
            .populate("probationPolicy", "name days description")
            .select("-password")
            .lean();

        if (!employee && !mongoose.Types.ObjectId.isValid(id)) {
            employee = await User.findById(id)
                .populate("managerId", "fullName employeeId designation department email")
                .populate("dottedManagerId", "fullName employeeId designation department email")
                .populate("probationPolicy", "name days description")
                .select("-password")
                .lean();
        }

        if (!employee) {
            return res.status(404).json({ success: false, message: "Employee not found." });
        }

        // Find assigned shift
        let assignedShift = await Shift.findOne({ assignedEmployees: employee._id })
            .select("name code startTime endTime breakMinutes workingDays description")
            .lean();

        if (!assignedShift) {
            assignedShift = await Shift.findOne({ code: "GEN-01" })
                .select("name code startTime endTime breakMinutes workingDays description")
                .lean() || await Shift.findOne().select("name code startTime endTime breakMinutes workingDays description").lean();
        }

        employee.assignedShift = assignedShift || null;

        return res.status(200).json({ success: true, employee });
    } catch (error) {
        console.error("Get Employee By ID Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/* ─────────────────────────────────────────────
   CREATE EMPLOYEE
 ───────────────────────────────────────────── */
export const createEmployee = async (req, res) => {
    try {
        const {
            employeeId,
            firstName,
            lastName,
            email,
            phoneNumber,
            profilePicture,
            companyEntity,
            role,
            department,
            designation,
            managerId,
            dottedManagerId,
            employementType,
            workLocation,
            joiningDate,
            probationPeriod,
            probationPolicy,
            dateOfBirth,
            gender,
            bloodGroup,
            fatherName,
            emergencyContactNumber,
            presentAddress,
            permanentAddress,
            paymentMode,
            bankName,
            accountNumber,
            ifscCode,
            panNumber,
            salaryStructure,
            casualLeave,
            sickLeave,
            earnedLeave,
            compOffLeave,
            compOff,
            password,
            status,
            permissions
        } = req.body;

        // Required fields (excluding lastName)
        if (!employeeId || !firstName || !email || !password || !role || !department || !designation || !employementType || !workLocation || !joiningDate) {
            return res.status(400).json({
                success: false,
                message: "Employee ID, First Name, Email, Password, Role, Department, Designation, Employment Type, Work Location, and Joining Date are required."
            });
        }

        // Email format
        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
        if (!emailRegex.test(email)) {
            return res.status(400).json({ success: false, message: "Invalid email format." });
        }

        // Password length
        if (password.length < 8) {
            return res.status(400).json({ success: false, message: "Password must be at least 8 characters." });
        }

        // Duplicate check
        const existing = await User.findOne({ $or: [{ email: email.toLowerCase() }, { employeeId }] });
        if (existing) {
            return res.status(400).json({
                success: false,
                message: existing.email === email.toLowerCase() ? "Email already registered." : "Employee ID already exists."
            });
        }

        const hashedPassword = await bcrypt.hash(password, 10);

        const isHrOrAdmin = role === "global_admin" || role === "hr";
        const isManagerOrAdmin = isHrOrAdmin || role === "manager" || role === "management";
        const defaultPermissions = {
            dashboard: true,
            me: true,
            approvals: role === "global_admin" || role === "admin" || role === "manager",
            myTeam: {
                access: isManagerOrAdmin,
                teamSummary: isManagerOrAdmin,
                teamMembers: isManagerOrAdmin,
                teamAttendance: isManagerOrAdmin,
                teamLeaves: isManagerOrAdmin,
                teamPerformance: isManagerOrAdmin
            },
            myFinances: true,
            documents: {
                companyDocuments: true,
                employeeDocuments: isHrOrAdmin
            },
            timeAndAttend: isHrOrAdmin,
            employees: isHrOrAdmin,
            payroll: isHrOrAdmin,
            recruitment: isHrOrAdmin,
            hire: isHrOrAdmin,
            offboardingAndOnboarding: isHrOrAdmin,
            organization: isHrOrAdmin,
            probation: isHrOrAdmin,
            fileManager: true
        };

        const resolvedPermissions = permissions 
            ? (typeof permissions === "string" ? JSON.parse(permissions) : permissions)
            : defaultPermissions;

        let finalRole = role === "admin" ? "global_admin" : role;
        let finalEmpType = employementType;
        if (finalRole === "intern") {
            finalEmpType = "intern";
        } else if (finalEmpType === "intern" && (!finalRole || finalRole === "employee")) {
            finalRole = "intern";
        }

        let finalProbationPeriod = probationPeriod !== undefined && probationPeriod !== "" ? Number(probationPeriod) : 0;
        let finalProbationPolicy = probationPolicy || null;
        if (finalProbationPolicy) {
            const policyDoc = await ProbationPolicy.findById(finalProbationPolicy);
            if (policyDoc) {
                finalProbationPeriod = policyDoc.days;
            }
        }

        const employee = await User.create({
            employeeId,
            firstName,
            lastName: lastName || "",
            fullName: lastName ? `${firstName} ${lastName}` : firstName,
            email: email.toLowerCase(),
            password: hashedPassword,
            plainPassword: password,
            phoneNumber: phoneNumber || "",
            profilePicture: profilePicture || "",
            companyEntity: companyEntity || "Idea Fueled",
            role: finalRole,
            department,
            designation,
            managerId: managerId || null,
            dottedManagerId: dottedManagerId || null,
            employementType: finalEmpType,
            workLocation,
            joiningDate,
            probationPeriod: finalProbationPeriod,
            probationPolicy: finalProbationPolicy,
            dateOfBirth: dateOfBirth || null,
            gender: gender || undefined,
            bloodGroup: bloodGroup || undefined,
            fatherName: fatherName || "",
            emergencyContactNumber: emergencyContactNumber || undefined,
            presentAddress: presentAddress || "",
            permanentAddress: permanentAddress || "",
            paymentMode: paymentMode || "Bank Transfer",
            bankName: bankName || "",
            accountNumber: accountNumber || "",
            ifscCode: ifscCode || "",
            panNumber: panNumber || "",
            salaryStructure: salaryStructure || { ctc: 0, basic: 0, hra: 0, medicalAllowance: 0, conveyanceAllowance: 0, specialAllowance: 0, otherAllowances: 0 },
            leaveBalance: {
                casual: { total: casualLeave !== undefined && casualLeave !== "" && Number.isFinite(Number(casualLeave)) ? Number(casualLeave) : 8, used: 0, pending: 0 },
                sick: { total: sickLeave !== undefined && sickLeave !== "" && Number.isFinite(Number(sickLeave)) ? Number(sickLeave) : 6, used: 0, pending: 0 },
                earned: { total: earnedLeave !== undefined && earnedLeave !== "" && Number.isFinite(Number(earnedLeave)) ? Number(earnedLeave) : 20, used: 0, pending: 0 },
                compOff: {
                    total: (() => {
                        const rawCompOff = compOffLeave !== undefined ? compOffLeave : compOff;
                        const parsed = rawCompOff !== undefined && rawCompOff !== null && rawCompOff !== "" ? Number(rawCompOff) : 0;
                        return Number.isFinite(parsed) ? parsed : 0;
                    })(),
                    used: 0,
                    pending: 0
                }
            },
            status: status || "active",
            permissions: resolvedPermissions
        });

        // Generate password setup token and dispatch welcome email to the newly created employee
        try {
            const resetToken = crypto.randomBytes(32).toString("hex");
            const tokenExpiry = new Date(Date.now() + 48 * 60 * 60 * 1000); // 48 hours

            await User.findByIdAndUpdate(employee._id, {
                resetPasswordToken: resetToken,
                resetPasswordExpires: tokenExpiry
            });

            const frontendBase = process.env.FRONTEND_URL || "https://hrms-lyart-three-62.vercel.app";
            const resetUrl = `${frontendBase.replace(/\/+$/, "")}/reset-password?token=${resetToken}&email=${encodeURIComponent(employee.email)}`;

            sendAccountWelcomeEmail({
                to: employee.email,
                name: employee.fullName || employee.firstName,
                employeeId: employee.employeeId,
                email: employee.email,
                role: employee.role,
                department: employee.department,
                resetUrl
            }).catch(err => console.warn("Welcome email async dispatch failed:", err.message));
        } catch (mailErr) {
            console.warn("Failed to generate welcome email token:", mailErr.message);
        }

        const populated = await User.findById(employee._id)
            .populate("managerId", "fullName employeeId")
            .populate("dottedManagerId", "fullName employeeId")
            .select("-password")
            .lean();

        return res.status(201).json({ success: true, message: "Employee created successfully.", employee: populated });
    } catch (error) {
        console.error("Create Employee Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/* ─────────────────────────────────────────────
   UPDATE EMPLOYEE
 ───────────────────────────────────────────── */
export const updateEmployee = async (req, res) => {
    try {
        const { id } = req.params;
        const {
            employeeId,
            firstName,
            lastName,
            email,
            phoneNumber,
            profilePicture,
            companyEntity,
            role,
            department,
            designation,
            managerId,
            dottedManagerId,
            employementType,
            workLocation,
            joiningDate,
            probationPeriod,
            dateOfBirth,
            gender,
            bloodGroup,
            fatherName,
            emergencyContactNumber,
            presentAddress,
            permanentAddress,
            paymentMode,
            bankName,
            accountNumber,
            ifscCode,
            panNumber,
            salaryStructure,
            casualLeave,
            sickLeave,
            earnedLeave,
            compOffLeave,
            compOff,
            status,
            password,
            permissions
        } = req.body;

        const employee = await User.findById(id);
        if (!employee) {
            return res.status(404).json({ success: false, message: "Employee not found." });
        }

        // Check employeeId uniqueness if changed
        if (employeeId && employeeId.trim() !== employee.employeeId) {
            const employeeIdExists = await User.findOne({ employeeId: employeeId.trim(), _id: { $ne: id } });
            if (employeeIdExists) {
                return res.status(400).json({ success: false, message: "Employee ID already exists." });
            }
            employee.employeeId = employeeId.trim();
        }

        // Check email uniqueness if changed
        if (email && email.toLowerCase() !== employee.email) {
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
            if (!emailRegex.test(email)) {
                return res.status(400).json({ success: false, message: "Invalid email format." });
            }
            const emailExists = await User.findOne({ email: email.toLowerCase(), _id: { $ne: id } });
            if (emailExists) {
                return res.status(400).json({ success: false, message: "Email already in use." });
            }
            employee.email = email.toLowerCase();
        }

        if (firstName) employee.firstName = firstName;
        if (lastName !== undefined) employee.lastName = lastName || "";
        
        // Recompute fullName
        const currentFirst = firstName || employee.firstName;
        const currentLast = lastName !== undefined ? lastName : employee.lastName;
        employee.fullName = currentLast ? `${currentFirst} ${currentLast}` : currentFirst;

        if (phoneNumber !== undefined) employee.phoneNumber = phoneNumber;
        if (profilePicture !== undefined) employee.profilePicture = profilePicture;
        if (companyEntity) employee.companyEntity = companyEntity;
        if (paymentMode !== undefined) employee.paymentMode = paymentMode;
        if (bankName !== undefined) employee.bankName = bankName;
        if (accountNumber !== undefined) employee.accountNumber = accountNumber;
        if (ifscCode !== undefined) employee.ifscCode = ifscCode;
        if (panNumber !== undefined) employee.panNumber = panNumber;
        if (req.body.aadhaarNumber !== undefined) employee.aadhaarNumber = req.body.aadhaarNumber;
        if (salaryStructure !== undefined) employee.salaryStructure = salaryStructure;
        if (role) employee.role = role === "admin" ? "global_admin" : role;
        if (department) employee.department = department;
        if (designation) employee.designation = designation;
        
        if (managerId !== undefined) employee.managerId = managerId || null;
        if (dottedManagerId !== undefined) employee.dottedManagerId = dottedManagerId || null;
        
        if (employementType) employee.employementType = employementType;
        if (employee.role === "intern") {
            employee.employementType = "intern";
        } else if (employee.employementType === "intern" && employee.role === "employee") {
            employee.role = "intern";
        }
        if (workLocation) employee.workLocation = workLocation;
        if (joiningDate) employee.joiningDate = joiningDate;
        if (req.body.probationPolicy !== undefined) {
            employee.probationPolicy = req.body.probationPolicy || null;
            if (req.body.probationPolicy) {
                const policyDoc = await ProbationPolicy.findById(req.body.probationPolicy);
                if (policyDoc) {
                    employee.probationPeriod = policyDoc.days;
                }
            } else if (probationPeriod !== undefined && probationPeriod !== "") {
                employee.probationPeriod = Number(probationPeriod);
            }
        } else if (probationPeriod !== undefined && probationPeriod !== "") {
            employee.probationPeriod = Number(probationPeriod);
        }
        if (dateOfBirth !== undefined) employee.dateOfBirth = dateOfBirth || null;
        if (gender) employee.gender = gender;
        if (bloodGroup !== undefined) employee.bloodGroup = bloodGroup;
        if (fatherName !== undefined) employee.fatherName = fatherName;
        if (emergencyContactNumber !== undefined) employee.emergencyContactNumber = emergencyContactNumber;
        if (presentAddress !== undefined) employee.presentAddress = presentAddress;
        if (permanentAddress !== undefined) employee.permanentAddress = permanentAddress;
        if (req.body.aboutMe !== undefined) employee.aboutMe = req.body.aboutMe;
        if (req.body.skills !== undefined) employee.skills = req.body.skills;
        if (req.body.interests !== undefined) employee.interests = req.body.interests;
        if (req.body.emergencyContactName !== undefined) employee.emergencyContactName = req.body.emergencyContactName;
        if (req.body.emergencyContactRelation !== undefined) employee.emergencyContactRelation = req.body.emergencyContactRelation;
        if (req.body.maritalStatus !== undefined) employee.maritalStatus = req.body.maritalStatus;
        if (req.body.education !== undefined) employee.education = req.body.education;
        if (req.body.experienceTimeline !== undefined) employee.experienceTimeline = req.body.experienceTimeline;
        if (req.body.userDocuments !== undefined) employee.userDocuments = req.body.userDocuments;
        if (req.body.assets !== undefined) employee.assets = req.body.assets;
        if (req.body.activities !== undefined) employee.activities = req.body.activities;
        if (status) employee.status = status;

        if (permissions !== undefined) {
            employee.permissions = typeof permissions === "string" ? JSON.parse(permissions) : permissions;
            employee.markModified("permissions");
        }

        // Update leave balances if provided
        if (casualLeave !== undefined) employee.leaveBalance.casual.total = Number(casualLeave);
        if (sickLeave !== undefined) employee.leaveBalance.sick.total = Number(sickLeave);
        if (earnedLeave !== undefined) employee.leaveBalance.earned.total = Number(earnedLeave);
        const resolvedCompOff = compOffLeave !== undefined ? compOffLeave : compOff;
        if (resolvedCompOff !== undefined && resolvedCompOff !== null && resolvedCompOff !== "") {
            const parsedCompOff = Number(resolvedCompOff);
            if (Number.isFinite(parsedCompOff)) {
                if (!employee.leaveBalance.compOff) {
                    employee.leaveBalance.compOff = { total: 0, used: 0, pending: 0 };
                }
                employee.leaveBalance.compOff.total = parsedCompOff;
            }
        }

        // Update password if provided
        if (password && password.length >= 8) {
            employee.password = await bcrypt.hash(password, 10);
            employee.plainPassword = password;
        }

        await employee.save();

        const updated = await User.findById(id)
            .populate("managerId", "fullName employeeId")
            .populate("dottedManagerId", "fullName employeeId")
            .select("-password")
            .lean();

        return res.status(200).json({ success: true, message: "Employee updated successfully.", employee: updated });
    } catch (error) {
        console.error("Update Employee Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/* ─────────────────────────────────────────────
   DEACTIVATE EMPLOYEE
 ───────────────────────────────────────────── */
export const deactivateEmployee = async (req, res) => {
    try {
        const { id } = req.params;
        const employee = await User.findById(id);
        if (!employee) {
            return res.status(404).json({ success: false, message: "Employee not found." });
        }

        employee.status = "inactive";
        await employee.save();

        return res.status(200).json({
            success: true,
            message: "Employee deactivated successfully.",
            employee: { _id: employee._id, status: employee.status }
        });
    } catch (error) {
        console.error("Deactivate Employee Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/* ─────────────────────────────────────────────
   CHECK EMPLOYEE ID UNIQUENESS
 ───────────────────────────────────────────── */
export const checkEmployeeId = async (req, res) => {
    try {
        const { employeeId } = req.query;
        if (!employeeId) {
            return res.status(400).json({ success: false, message: "Employee ID is required." });
        }
        const existing = await User.findOne({ employeeId });
        return res.status(200).json({ success: true, available: !existing });
    } catch (error) {
        return res.status(500).json({ success: false, message: error.message });
    }
};

/* ─────────────────────────────────────────────
   GET DEPARTMENTS
 ───────────────────────────────────────────── */
export const getDepartments = async (req, res) => {
    try {
        // Query distinct names from Department collection
        const customDepts = await Department.distinct("name");
        let uniqueDepts = customDepts;
        
        // If collection is empty, initialize with default departments
        if (uniqueDepts.length === 0) {
            const defaultDepts = ["Engineering", "HR", "Marketing", "Sales", "Finance", "Operations"];
            await Department.insertMany(defaultDepts.map(name => ({ name })));
            uniqueDepts = defaultDepts;
        }

        // Also merge any other unique departments currently assigned to Users just in case
        const userDepts = await User.distinct("department");
        uniqueDepts = Array.from(new Set([...uniqueDepts, ...userDepts].filter(Boolean))).sort();

        return res.status(200).json({
            success: true,
            departments: uniqueDepts
        });
    } catch (error) {
        console.error("Get Departments Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/* ─────────────────────────────────────────────
   CREATE DEPARTMENT
 ───────────────────────────────────────────── */
export const createDepartment = async (req, res) => {
    try {
        const { name } = req.body;
        if (!name || !name.trim()) {
            return res.status(400).json({ success: false, message: "Department name is required." });
        }

        const existing = await Department.findOne({ name: { $regex: new RegExp(`^${name.trim()}$`, "i") } });
        if (existing) {
            return res.status(400).json({ success: false, message: "Department already exists." });
        }

        const newDept = new Department({ name: name.trim() });
        await newDept.save();

        return res.status(201).json({
            success: true,
            message: "Department created successfully.",
            department: newDept
        });
    } catch (error) {
        console.error("Create Department Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/* ─────────────────────────────────────────────
   UPDATE DEPARTMENT
 ───────────────────────────────────────────── */
export const updateDepartment = async (req, res) => {
    try {
        const { oldName, newName } = req.body;
        if (!oldName || !newName || !newName.trim()) {
            return res.status(400).json({ success: false, message: "Old name and new name are required." });
        }

        const trimmedNewName = newName.trim();
        if (oldName.toLowerCase() === trimmedNewName.toLowerCase()) {
            return res.status(200).json({ success: true, message: "Department renamed successfully." });
        }

        // Check if new name already exists
        const exists = await Department.findOne({ name: { $regex: new RegExp(`^${trimmedNewName}$`, "i") } });
        if (exists) {
            return res.status(400).json({ success: false, message: "Department with new name already exists." });
        }

        // Update the department in the Department collection or create it if missing
        await Department.findOneAndUpdate(
            { name: oldName },
            { name: trimmedNewName },
            { new: true, upsert: true }
        );

        // Update all users belonging to this department
        await User.updateMany({ department: oldName }, { department: trimmedNewName });

        return res.status(200).json({
            success: true,
            message: "Department updated successfully."
        });
    } catch (error) {
        console.error("Update Department Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/* ─────────────────────────────────────────────
   DELETE DEPARTMENT
 ───────────────────────────────────────────── */
export const deleteDepartment = async (req, res) => {
    try {
        const { name } = req.body;
        if (!name) {
            return res.status(400).json({ success: false, message: "Department name is required." });
        }

        // Delete from collection
        await Department.deleteOne({ name });

        // Set department of all users in this department to ""
        await User.updateMany({ department: name }, { department: "" });

        return res.status(200).json({
            success: true,
            message: "Department deleted successfully."
        });
    } catch (error) {
        console.error("Delete Department Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/* ─────────────────────────────────────────────
   GET ALL MANAGERS / EMPLOYEES FOR SELECTION
 ───────────────────────────────────────────── */
export const getManagers = async (req, res) => {
    try {
        const managers = await User.find({ status: "active" })
            .select("fullName firstName lastName employeeId designation department")
            .sort({ fullName: 1 })
            .lean();

        return res.status(200).json({
            success: true,
            managers
        });
    } catch (error) {
        console.error("Get Managers Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/* ─────────────────────────────────────────────
   GET HR VISIBLE EMPLOYEES
 ───────────────────────────────────────────── */
export const getHRVisibility = async (req, res) => {
    try {
        const { hrId } = req.params;
        const hrUser = await User.findById(hrId)
            .populate("visibleEmployees", "fullName firstName lastName employeeId designation department email profilePicture")
            .lean();
        if (!hrUser) {
            return res.status(404).json({ success: false, message: "HR user not found." });
        }
        return res.status(200).json({
            success: true,
            visibleEmployees: hrUser.visibleEmployees || []
        });
    } catch (error) {
        console.error("Get HR Visibility Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/* ─────────────────────────────────────────────
   UPDATE HR VISIBLE EMPLOYEES (Global Admin Only)
 ───────────────────────────────────────────── */
export const updateHRVisibility = async (req, res) => {
    try {
        const { hrId } = req.params;
        const { employeeIds } = req.body;

        const currentUserId = req.user?.id || req.user?.userId;
        const currentUser = await User.findById(currentUserId).lean();
        if (!currentUser || currentUser.role !== "global_admin") {
            return res.status(403).json({ success: false, message: "Only Global Admin can configure HR employee visibility." });
        }

        const hrUser = await User.findById(hrId);
        if (!hrUser) {
            return res.status(404).json({ success: false, message: "HR user not found." });
        }

        hrUser.visibleEmployees = Array.isArray(employeeIds) ? employeeIds : [];
        await hrUser.save();

        const updated = await User.findById(hrId)
            .populate("visibleEmployees", "fullName firstName lastName employeeId designation department email profilePicture")
            .lean();

        return res.status(200).json({
            success: true,
            message: "HR employee visibility updated successfully.",
            visibleEmployees: updated.visibleEmployees || []
        });
    } catch (error) {
        console.error("Update HR Visibility Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/* ─────────────────────────────────────────────
   INVITE / RE-INVITE EMPLOYEE (Global Admin Only)
 ───────────────────────────────────────────── */
export const inviteEmployee = async (req, res) => {
    try {
        const callerRole = (req.user?.role || "").toLowerCase();
        if (callerRole !== "global_admin") {
            return res.status(403).json({ success: false, message: "Only Global Admin can invite employees." });
        }

        const { id } = req.params;
        const employee = await User.findById(id);
        if (!employee) {
            return res.status(404).json({ success: false, message: "Employee not found." });
        }

        const inviteToken = crypto.randomBytes(32).toString("hex");
        const tokenExpiry = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000); // 7 days

        employee.invitationToken = inviteToken;
        employee.invitationTokenExpires = tokenExpiry;
        employee.invitationSent = true;
        employee.invitationSentAt = new Date();
        await employee.save();

        const frontendBase = process.env.FRONTEND_URL || "https://hrms.ideafueled.com";
        const setPasswordUrl = `${frontendBase.replace(/\/+$/, "")}/set-password?token=${inviteToken}&email=${encodeURIComponent(employee.email)}`;

        let emailDelivered = true;
        let emailError = null;

        try {
            const emailResult = await sendAccountWelcomeEmail({
                to: employee.email,
                name: employee.fullName || `${employee.firstName} ${employee.lastName || ''}`.trim(),
                employeeId: employee.employeeId,
                email: employee.email,
                role: employee.role,
                department: employee.department,
                resetUrl: setPasswordUrl
            });

            if (emailResult && emailResult.delivered === false) {
                emailDelivered = false;
                emailError = emailResult.error || "SMTP delivery failed";
            }
        } catch (err) {
            console.error("Invite email delivery failed:", err);
            emailDelivered = false;
            emailError = err.message || "Failed to send email via SMTP";
        }

        if (!emailDelivered) {
            return res.status(200).json({
                success: true,
                emailDelivered: false,
                warning: true,
                setPasswordUrl,
                message: `Invitation generated, but email delivery failed (${emailError}). Please update your Gmail SMTP App Password or share the setup link directly.`,
                invitationSent: true,
                invitationSentAt: employee.invitationSentAt
            });
        }

        return res.status(200).json({
            success: true,
            emailDelivered: true,
            setPasswordUrl,
            message: `Invitation email sent successfully to ${employee.email}`,
            invitationSent: true,
            invitationSentAt: employee.invitationSentAt
        });
    } catch (error) {
        console.error("Invite Employee Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};

/* ─────────────────────────────────────────────
   SET PASSWORD VIA INVITATION LINK (Public)
 ───────────────────────────────────────────── */
export const setPasswordViaInvite = async (req, res) => {
    try {
        const { token, password } = req.body;
        if (!token || !password) {
            return res.status(400).json({ success: false, message: "Token and password are required." });
        }
        if (password.length < 8) {
            return res.status(400).json({ success: false, message: "Password must be at least 8 characters long." });
        }

        const employee = await User.findOne({
            invitationToken: token,
            invitationTokenExpires: { $gt: new Date() }
        });

        if (!employee) {
            return res.status(400).json({ success: false, message: "Invalid or expired invitation link. Please request a new invite from the Administrator." });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        employee.password = hashedPassword;
        employee.plainPassword = password;
        employee.invitationToken = null;
        employee.invitationTokenExpires = null;
        await employee.save();

        return res.status(200).json({
            success: true,
            message: "Password set successfully! You can now log in with your credentials."
        });
    } catch (error) {
        console.error("Set Password Via Invite Error:", error);
        return res.status(500).json({ success: false, message: error.message });
    }
};


