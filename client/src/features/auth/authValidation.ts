/**
 * Validation utilities for Auth module.
 * Aligns client-side checks with Figma UX copy and Backend validation rules.
 */

// University domain regex matching backend AuthService
export const UNIVERSITY_EMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@(hcmut\.edu\.vn|hcmussh\.edu\.vn)$/;

// 7-digit student ID regex
export const STUDENT_ID_REGEX = /^\d{7}$/;

// Password rules: at least 8 characters, 1 uppercase, 1 lowercase, 1 number, and 1 special character
export const PASSWORD_STRENGTH_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@$!%*?&])[A-Za-z\d@$!%*?&]{8,}$/;

export const authValidation = {
  /**
   * Validate university email format
   */
  validateEmail(email: string): string | null {
    const trimmed = email.trim();
    if (!trimmed) {
      return 'Email is required';
    }
    if (!UNIVERSITY_EMAIL_REGEX.test(trimmed)) {
      return 'Email must belong to @hcmut.edu.vn or @hcmussh.edu.vn';
    }
    return null;
  },

  /**
   * Validate Student ID (7 digits per Figma and HCMUT standard)
   */
  validateStudentId(studentId: string): string | null {
    const trimmed = studentId.trim();
    if (!trimmed) {
      return 'Student ID is required';
    }
    if (!STUDENT_ID_REGEX.test(trimmed)) {
      return 'Enter a valid 7-digit student ID.';
    }
    return null;
  },

  /**
   * Validate Password strength
   */
  validatePassword(password: string): string | null {
    if (!password) {
      return 'Password is required';
    }
    if (!PASSWORD_STRENGTH_REGEX.test(password)) {
      return 'Use 8+ characters with at least one uppercase, one number and one special character .';
    }
    return null;
  },

  /**
   * Validate Password confirmation match
   */
  validateConfirmPassword(password: string, confirmPassword: string): string | null {
    if (!confirmPassword) {
      return 'Please re-enter your password';
    }
    if (password !== confirmPassword) {
      return 'Passwords do not match.';
    }
    return null;
  },

  /**
   * Validate Full Name (required by backend)
   */
  validateFullName(fullName: string): string | null {
    const trimmed = fullName.trim();
    if (!trimmed) {
      return 'Full name is required';
    }
    if (trimmed.length < 2) {
      return 'Please enter your full name';
    }
    return null;
  },
};

export default authValidation;
