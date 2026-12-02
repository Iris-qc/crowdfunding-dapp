// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {Crowdfunding} from "./Crowdfunding.sol";

contract CrowdfundingFactory {
    address[] public projects;
    event ProjectCreated(uint256 indexed id, address indexed project, address indexed creator);

    function createProject(Crowdfunding.Project calldata project) external returns (address deployed) {
        deployed = address(new Crowdfunding(msg.sender, project));
        uint256 id = projects.length;
        projects.push(deployed);
        emit ProjectCreated(id, deployed, msg.sender);
    }

    function projectCount() external view returns (uint256) {
        return projects.length;
    }
}
