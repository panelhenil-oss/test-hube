// FOTON: 8 markers taken from OpenCV's DICT_4X4_1000 (ids 0-7). Minimum Hamming distance
// between any two of them, rotations included, is 6, so up to 2 wrong bits are corrected safely.
AR.DICTIONARIES['FOTON8'] = {
  nBits: 16,
  tau: 2,
  codeList: [[181,50],[15,154],[51,45],[153,70],[84,158],[121,205],[158,46],[196,242]]
};
