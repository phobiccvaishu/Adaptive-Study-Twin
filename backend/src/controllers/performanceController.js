import Performance from '../models/Performance.js';
import StudyProfile from '../models/StudyProfile.js';
import { rewardStyleFromQuiz } from './aiController.js';

// @desc    Submit quiz result
// @route   POST /api/performance
export const submitResult = async (req, res) => {
  if (!req.user) {
    return res.status(401).json({ message: 'Not authorized' });
  }

  const { subject, topic, score, totalQuestions, timeSpent } = req.body;
  const accuracy = (score / totalQuestions) * 100;

  try {
    const result = await Performance.create({
      user: req.user._id,
      subject,
      topic,
      score,
      totalQuestions,
      accuracy,
      timeSpent,
    });

    const profile = await StudyProfile.findOne({ user: req.user._id });
    if (profile) {
      if (accuracy < 70) {
        const topicIdx = profile.weakTopics.findIndex(t => t.topic === topic);
        if (topicIdx > -1) {
          profile.weakTopics[topicIdx].lastScored = accuracy;
        } else {
          profile.weakTopics.push({ subject, topic, lastScored: accuracy });
        }
      } else {
        profile.weakTopics = profile.weakTopics.filter(t => t.topic !== topic);
      }
      await profile.save();
    }

    // Teach the study-style model whether the last teaching style actually worked.
    setImmediate(() => { rewardStyleFromQuiz(req.user._id, subject, accuracy); });

    res.status(201).json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Result submission failed' });
  }
};

// @desc    Get performance analytics
// @route   GET /api/performance/analytics
export const getAnalytics = async (req, res) => {
  if (!req.user) {
    return res.status(401).json({ message: 'Not authorized' });
  }

  try {
    const performance = await Performance.find({ user: req.user._id });
    
    const summary = {
      totalQuizzes: performance.length,
      averageAccuracy: performance.reduce((acc, curr) => acc + curr.accuracy, 0) / performance.length || 0,
      totalTimeSpent: performance.reduce((acc, curr) => acc + curr.timeSpent, 0),
      subjectBreakdown: {},
    };

    performance.forEach(p => {
      if (!summary.subjectBreakdown[p.subject]) {
        summary.subjectBreakdown[p.subject] = { count: 0, totalAccuracy: 0 };
      }
      summary.subjectBreakdown[p.subject].count++;
      summary.subjectBreakdown[p.subject].totalAccuracy += p.accuracy;
    });

    res.json(summary);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Failed to fetch analytics' });
  }
};
