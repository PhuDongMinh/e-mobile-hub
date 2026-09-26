import { loginDemoUserService } from './auth.service.js';

export async function loginDemoUser(req, res) {
  try {
    const { role } = req.body ?? {};
    const user = loginDemoUserService(role);

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Invalid demo account role',
      });
    }

    return res.json({
      success: true,
      user,
    });
  } catch (error) {
    return res.status(500).json({
      success: false,
      message: 'Unable to log in demo user',
    });
  }
}

export default loginDemoUser;
