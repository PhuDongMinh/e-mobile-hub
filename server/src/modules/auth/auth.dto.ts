export interface RegisterStudentDto {
  email: string;
  password: string;
  fullName: string;
  studentId?: string;
  phoneNumber?: string;
}

export interface LoginDto {
  email: string;
  password: string;
}
