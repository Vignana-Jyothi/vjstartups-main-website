const express = require('express');
const router = express.Router();
const prisma = require('../config/prisma');
const verifierAuth = require('../middlewares/verifierAuth');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// GET /announcements-api/ — returns all active announcements, sorted by createdAt descending
router.get('/', async (req, res) => {
  try {
    const announcements = await prisma.announcement.findMany({
      where: { isActive: true },
      orderBy: { createdAt: 'desc' }
    });
    
    res.json({
      success: true,
      announcements
    });
  } catch (error) {
    console.error('Error fetching announcements:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to fetch announcements'
    });
  }
});

// POST /announcements-api/ — create announcement (admin or wing master only)
router.post('/', verifierAuth, async (req, res) => {
  try {
    const cleanTitle = typeof req.body?.title === 'string' ? req.body.title.trim() : '';
    const cleanContent = typeof req.body?.content === 'string' ? req.body.content.trim() : '';

    // Basic validation
    if (!cleanTitle || !cleanContent) {
      return res.status(400).json({
        success: false,
        message: 'Title and content are required'
      });
    }

    // Create new announcement
    const announcement = await prisma.announcement.create({
      data: {
        title: cleanTitle,
        content: cleanContent,
        postedByName: [req.user.firstName, req.user.lastName].filter(Boolean).join(' ') || req.user.displayName || 'Anonymous',
        postedByEmail: req.user.email,
        isActive: true
      }
    });

    res.status(201).json({
      success: true,
      announcement
    });
  } catch (error) {
    console.error('Error creating announcement:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to create announcement'
    });
  }
});

// DELETE /announcements-api/:id — soft delete (set isActive: false)
router.delete('/:id', verifierAuth, async (req, res) => {
  try {
    const { id } = req.params;
    if (!UUID_RE.test(id)) {
      return res.status(404).json({
        success: false,
        message: 'Announcement not found'
      });
    }

    const announcement = await prisma.announcement.update({
      where: { id },
      data: { isActive: false }
    });

    res.json({
      success: true,
      message: 'Announcement deleted successfully',
      announcement
    });
  } catch (error) {
    if (error.code === 'P2025') {
      return res.status(404).json({
        success: false,
        message: 'Announcement not found'
      });
    }
    
    console.error('Error deleting announcement:', error);
    res.status(500).json({
      success: false,
      message: 'Failed to delete announcement'
    });
  }
});

module.exports = router;
