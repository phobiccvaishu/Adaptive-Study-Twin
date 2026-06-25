import StudyAnalytics from '../models/StudyAnalytics.js';

export const getAnalytics = async (req, res) => {
  try {
    const analytics = await StudyAnalytics.find({ user: req.user._id });
    res.json(analytics);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const recordInteraction = async (req, res) => {
    try {
        const { type, topic, duration } = req.body;
        const entry = await StudyAnalytics.create({
            user: req.user._id,
            type,
            topic,
            duration
        });
        res.status(201).json(entry);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
};

export const getFullAnalytics = async (req, res) => {
    return getAnalytics(req, res);
};
