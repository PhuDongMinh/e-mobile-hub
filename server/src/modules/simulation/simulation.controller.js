import { simulationService as defaultService } from './simulation.service.js';

export class SimulationController {
  constructor(service = defaultService) {
    this.service = service;
  }

  listSimulations = async (_req, res, next) => {
    try {
      const items = await this.service.listSimulations();
      res.status(200).json({
        success: true,
        status: 'success',
        data: items,
      });
    } catch (error) {
      next(error);
    }
  };

  getSimulationById = async (req, res, next) => {
    try {
      const item = await this.service.getSimulationById(req.params.id);
      res.status(200).json({
        success: true,
        status: 'success',
        data: item,
      });
    } catch (error) {
      next(error);
    }
  };

  createSimulation = async (req, res, next) => {
    try {
      const created = await this.service.createSimulation(
        req.body ?? {},
        req.user
      );
      res.status(201).json({
        success: true,
        status: 'success',
        data: created,
      });
    } catch (error) {
      next(error);
    }
  };

  updateSimulation = async (req, res, next) => {
    try {
      const updated = await this.service.updateSimulation(
        req.params.id,
        req.body ?? {}
      );
      res.status(200).json({
        success: true,
        status: 'success',
        data: updated,
      });
    } catch (error) {
      next(error);
    }
  };
}

export const simulationController = new SimulationController();
export function getSimulationController(_req, res, next) {
  return simulationController.listSimulations(_req, res, next);
}
export default simulationController;
