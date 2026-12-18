const express = require('express');
const { v4: uuidv4 } = require('uuid');
const router = express.Router();
const adminAuth = require('../middlewares/adminAuth');
const prisma = require('../config/prisma');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Apply admin auth to all routes in this router
router.use(adminAuth);

// ─── STATS ──────────────────────────────────────────────────────────────────

/**
 * GET /admin-api/stats
 * Returns aggregate counts for the dashboard overview
 */
router.get('/stats', async (req, res) => {
  try {
    const [totalUsers, totalStartups, totalIdeas, totalProblems,
           adminCount, recentProfiles, recentStartups] = await Promise.all([
      prisma.user.count({ where: { isActive: true } }),
      prisma.startup.count({ where: { deletedAt: null } }),
      prisma.idea.count(),
      prisma.problem.count(),
      prisma.organizationMemberProfile.count({ where: { publicRole: 'ADMIN', deletedAt: null } }),
      prisma.organizationMemberProfile.findMany({
        where: { deletedAt: null },
        select: {
          publicRole: true,
          updatedAt: true,
          user: { select: { firstName: true, lastName: true, displayName: true, email: true, avatar: true } }
        },
        orderBy: { updatedAt: 'desc' },
        take: 5
      }),
      prisma.startup.findMany({
        where: { deletedAt: null },
        select: {
          name: true,
          tagline: true,
          trlStage: true,
          createdAt: true
        },
        orderBy: { createdAt: 'desc' },
        take: 5
      })
    ]);

    // Monthly growth — last 6 months
    const sixMonthsAgo = new Date();
    sixMonthsAgo.setMonth(sixMonthsAgo.getMonth() - 5);
    sixMonthsAgo.setDate(1);
    sixMonthsAgo.setHours(0, 0, 0, 0);

    // Use raw queries for date grouping (PostgreSQL-specific)
    const userGrowth = await prisma.$queryRaw`
      SELECT
        EXTRACT(YEAR FROM updated_at) as year,
        EXTRACT(MONTH FROM updated_at) as month,
        COUNT(*) as count
      FROM users
      WHERE updated_at >= ${sixMonthsAgo} AND is_active = true
      GROUP BY year, month
      ORDER BY year, month
    `;

    const startupGrowth = await prisma.$queryRaw`
      SELECT
        EXTRACT(YEAR FROM created_at) as year,
        EXTRACT(MONTH FROM created_at) as month,
        COUNT(*) as count
      FROM vj_startups
      WHERE created_at >= ${sixMonthsAgo} AND deleted_at IS NULL
      GROUP BY year, month
      ORDER BY year, month
    `;

    // Format growth data to match original structure
    const formattedUserGrowth = userGrowth.map(row => ({
      _id: { year: Number(row.year), month: Number(row.month) },
      count: Number(row.count)
    }));

    const formattedStartupGrowth = startupGrowth.map(row => ({
      _id: { year: Number(row.year), month: Number(row.month) },
      count: Number(row.count)
    }));

    const formattedRecentUsers = recentProfiles.map(p => ({
      name: [p.user.firstName, p.user.lastName].filter(Boolean).join(' ') || p.user.displayName || p.user.email,
      email: p.user.email,
      picture: p.user.avatar,
      role: p.publicRole.toLowerCase(),
      updatedAt: p.updatedAt
    }));

    res.json({
      success: true,
      stats: {
        totalUsers,
        totalStartups,
        totalIdeas,
        totalProblems,
        adminCount,
      },
      charts: {
        userGrowth: formattedUserGrowth,
        startupGrowth: formattedStartupGrowth
      },
      recent: {
        users: formattedRecentUsers,
        startups: recentStartups
      }
    });
  } catch (err) {
    console.error('Admin stats error:', err);
    res.status(500).json({ success: false, message: 'Failed to load stats' });
  }
});

// ─── USERS ───────────────────────────────────────────────────────────────────

/**
 * GET /admin-api/users
 * Returns all users with pagination
 */
router.get('/users', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const search = req.query.search || '';

    const userWhere = { isActive: true };
    if (search) {
      userWhere.OR = [
        { firstName: { contains: search, mode: 'insensitive' } },
        { lastName: { contains: search, mode: 'insensitive' } },
        { displayName: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } }
      ];
    }

    const [profiles, total] = await Promise.all([
      prisma.organizationMemberProfile.findMany({
        where: { deletedAt: null, user: userWhere },
        select: {
          publicRole: true,
          updatedAt: true,
          user: { select: { id: true, firstName: true, lastName: true, displayName: true, email: true, avatar: true } }
        },
        orderBy: { updatedAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      }),
      prisma.organizationMemberProfile.count({ where: { deletedAt: null, user: userWhere } })
    ]);

    const formattedUsers = profiles.map(p => ({
      id: p.user.id,
      name: [p.user.firstName, p.user.lastName].filter(Boolean).join(' ') || p.user.displayName || p.user.email,
      email: p.user.email,
      picture: p.user.avatar,
      role: p.publicRole.toLowerCase(),
      updatedAt: p.updatedAt
    }));

    res.json({
      success: true,
      users: formattedUsers,
      total,
      page,
      totalPages: Math.ceil(total / limit)
    });
  } catch (err) {
    console.error('Admin users error:', err);
    res.status(500).json({ success: false, message: 'Failed to load users' });
  }
});

/**
 * PATCH /admin-api/users/:id/role
 * Promote or demote a user's role
 */
router.patch('/users/:id/role', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    const { role } = req.body;
    const validRoles = ['user', 'admin', 'student', 'wing_member', 'wing_master'];
    
    if (!validRoles.includes(role)) {
      return res.status(400).json({ success: false, message: 'Invalid role' });
    }

    // Convert to enum format
    const enumRole = role.toUpperCase();

    // Prevent self-demotion
    if (req.adminUser.id === req.params.id && enumRole !== 'ADMIN') {
      return res.status(400).json({ success: false, message: 'You cannot demote yourself' });
    }

    const existingProfile = await prisma.organizationMemberProfile.findUnique({
      where: { userId: req.params.id },
      select: {
        publicRole: true,
        publicAdminToken: true,
        publicAdminTokenCreatedAt: true
      }
    });

    if (!existingProfile) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const updateData = {
      publicRole: enumRole
    };

    // WING_MEMBER and WING_MASTER need a Bearer token too (e.g. to verify
    // problems), not just ADMIN - otherwise they're promoted into a role
    // they have no way to authenticate as.
    const TOKEN_ROLES = ['ADMIN', 'WING_MEMBER', 'WING_MASTER'];

    if (TOKEN_ROLES.includes(enumRole)) {
      const thirtyDays = 30 * 24 * 60 * 60 * 1000;
      const hasValidToken =
        TOKEN_ROLES.includes(existingProfile.publicRole) &&
        Boolean(existingProfile.publicAdminToken) &&
        (!existingProfile.publicAdminTokenCreatedAt ||
          Date.now() - existingProfile.publicAdminTokenCreatedAt.getTime() <= thirtyDays);

      if (!hasValidToken) {
        updateData.publicAdminToken = uuidv4();
        updateData.publicAdminTokenCreatedAt = new Date();
      }
    } else {
      updateData.publicAdminToken = null;
      updateData.publicAdminTokenCreatedAt = null;
    }

    const profile = await prisma.organizationMemberProfile.update({
      where: { userId: req.params.id },
      data: updateData,
      select: {
        publicRole: true,
        user: { select: { id: true, firstName: true, lastName: true, displayName: true, email: true } }
      }
    });

    const formattedUser = {
      id: profile.user.id,
      name: [profile.user.firstName, profile.user.lastName].filter(Boolean).join(' ') || profile.user.displayName || profile.user.email,
      email: profile.user.email,
      role: profile.publicRole.toLowerCase()
    };

    res.json({ success: true, user: formattedUser });
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    console.error('Admin role update error:', err);
    res.status(500).json({ success: false, message: 'Failed to update role' });
  }
});

/**
 * DELETE /admin-api/users/:id
 * Deactivates a user (sets is_active = false, Django's own convention for
 * this table - it has no deletedAt/soft-delete column of its own, unlike
 * the other merged tables). A hard delete here would cascade against every
 * Plane workspace/project/issue relationship this User has - far too
 * dangerous now that this is the same users table Plane's whole instance
 * depends on.
 */
router.delete('/users/:id', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    if (req.adminUser.id === req.params.id) {
      return res.status(400).json({ success: false, message: 'You cannot delete yourself' });
    }

    await prisma.user.update({
      where: { id: req.params.id },
      data: { isActive: false }
    });

    res.json({ success: true, message: 'User deleted' });
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    console.error('Admin delete user error:', err);
    res.status(500).json({ success: false, message: 'Failed to delete user' });
  }
});

// ─── STARTUPS ────────────────────────────────────────────────────────────────

/**
 * GET /admin-api/startups
 * All startups with full details for admin review
 */
router.get('/startups', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const search = req.query.search || '';
    const stageFilter = req.query.stage;

    const where = { deletedAt: null };
    if (search) {
      where.name = { contains: search, mode: 'insensitive' };
    }
    if (stageFilter) {
      where.trlStage = parseInt(stageFilter);
    }

    const [startups, total] = await Promise.all([
      prisma.startup.findMany({
        where,
        include: {
          creator: {
            select: {
              firstName: true,
              lastName: true,
              displayName: true,
              email: true,
              avatar: true
            }
          }
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      }),
      prisma.startup.count({ where })
    ]);

    res.json({ 
      success: true, 
      startups, 
      total, 
      page, 
      totalPages: Math.ceil(total / limit) 
    });
  } catch (err) {
    console.error('Admin startups error:', err);
    res.status(500).json({ success: false, message: 'Failed to load startups' });
  }
});

/**
 * PATCH /admin-api/startups/:id/stage
 * Update startup stage (1–9)
 */
router.patch('/startups/:id/stage', async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) {
      return res.status(404).json({ success: false, message: 'Startup not found' });
    }
    const parsedStage = Number(req.body.stage);
    if (!Number.isInteger(parsedStage) || parsedStage < 1 || parsedStage > 9) {
      return res.status(400).json({ success: false, message: 'Stage must be 1–9' });
    }

    const startup = await prisma.startup.update({
      where: { id: req.params.id },
      data: { trlStage: parsedStage },
      select: {
        id: true,
        name: true,
        trlStage: true
      }
    });

    res.json({ success: true, startup });
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Startup not found' });
    }
    console.error('Admin stage update error:', err);
    res.status(500).json({ success: false, message: 'Failed to update stage' });
  }
});

// ─── IDEAS ───────────────────────────────────────────────────────────────────

/**
 * GET /admin-api/ideas
 * All ideas for admin review
 */
router.get('/ideas', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const search = req.query.search || '';

    const where = search 
      ? { title: { contains: search, mode: 'insensitive' } } 
      : {};

    const [ideas, total] = await Promise.all([
      prisma.idea.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      }),
      prisma.idea.count({ where })
    ]);

    res.json({ 
      success: true, 
      ideas, 
      total, 
      page, 
      totalPages: Math.ceil(total / limit) 
    });
  } catch (err) {
    console.error('Admin ideas error:', err);
    res.status(500).json({ success: false, message: 'Failed to load ideas' });
  }
});

// ─── PROBLEMS ────────────────────────────────────────────────────────────────

/**
 * GET /admin-api/problems
 * All problems for admin review
 */
router.get('/problems', async (req, res) => {
  try {
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const search = req.query.search || '';

    const where = search 
      ? { title: { contains: search, mode: 'insensitive' } } 
      : {};

    const [problems, total] = await Promise.all([
      prisma.problem.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * limit,
        take: limit
      }),
      prisma.problem.count({ where })
    ]);

    res.json({ 
      success: true, 
      problems, 
      total, 
      page, 
      totalPages: Math.ceil(total / limit) 
    });
  } catch (err) {
    console.error('Admin problems error:', err);
    res.status(500).json({ success: false, message: 'Failed to load problems' });
  }
});

module.exports = router;
