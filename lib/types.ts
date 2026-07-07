export type WordFeedback = {
  word: string;
  errorType: 'mispronunciation' | 'omission' | 'insertion' | 'unclear' | 'none';
  accuracyScore: number;
};

export type AssessmentResponse = {
  overallScore: number;
  accuracyScore: number;
  fluencyScore: number;
  completenessScore: number;
  pronunciationScore: number;
  transcript: string;
  transcriptWords: WordFeedback[];
  words: WordFeedback[];
};
