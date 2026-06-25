import StudyProfile from '../models/StudyProfile.js';

export const getProfile = async (req, res) => {
  try {
    let profile = await StudyProfile.findOne({ user: req.user._id });
    if (!profile) {
      profile = await StudyProfile.create({ user: req.user._id });
    }
    res.json(profile);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};

export const updateProfile = async (req, res) => {
  try {
    const profile = await StudyProfile.findOneAndUpdate(
      { user: req.user._id },
      { $set: req.body },
      { new: true, upsert: true }
    );
    res.json(profile);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
};
